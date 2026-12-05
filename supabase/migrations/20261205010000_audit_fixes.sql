-- Audit fixes (Wave 1 audit-supabase + Wave 2 w2-sync-conflicts & w2-security-adversarial).
-- Idempotent functions, indexes, note attachment ownership binding, sync conflict fixes, and cron cleanup.

-- ---------- 1. Rate limiting: client_key() & report_upload_ok() ----------

-- Rightmost X-Forwarded-For hop (appended by platform proxy), null-safe JSON cast, 64-char cap.
create or replace function public.client_key() returns text
language sql stable set search_path = '' as $$
  select coalesce(
    auth.uid()::text,
    nullif(left(h->>'cf-connecting-ip', 64), ''),
    nullif(left(trim(regexp_replace(h->>'x-forwarded-for', '^.*,', '')), 64), '')
  )
  from (select nullif(current_setting('request.headers', true), '')::json as h) x;
$$;

-- Check per-caller budget FIRST so one caller cannot exhaust the global bucket.
create or replace function public.report_upload_ok() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  k text := coalesce(public.client_key(), 'anon');
begin
  if not public.hit_rate('report:upload:' || k, 10, interval '1 hour') then
    return false;
  end if;
  return public.hit_rate('report:upload', 400, interval '1 hour');
end $$;

-- ---------- 2. Rate counts & agent_clients pruning + missing indexes ----------

create index if not exists rate_counts_bucket on public.rate_counts (bucket);
create index if not exists task_personal_version on public.task_personal (account_id, version);
create index if not exists container_placement_version on public.container_placement (account_id, version);

create or replace function public.prune_rate_counts() returns void
language sql security definer set search_path = '' as $$
  delete from public.rate_counts where bucket < now() - interval '2 days';
$$;
revoke all on function public.prune_rate_counts() from public, anon, authenticated;
grant execute on function public.prune_rate_counts() to service_role;

select cron.schedule('prune-rate-counts', '17 * * * *', 'select public.prune_rate_counts()');
select cron.schedule('agent-clients-expire', '41 * * * *', 'select public.agent_clients_expire()');

-- ---------- 3. Note attachment ownership binding & share attachment binding ----------

create table if not exists public.note_attachment_owners (
  name          text not null,
  task_owner_id uuid not null references auth.users on delete cascade,
  task_id       text not null,
  primary key (name, task_owner_id, task_id)
);
create index if not exists note_attachment_owners_task on public.note_attachment_owners (task_owner_id, task_id);
alter table public.note_attachment_owners enable row level security;
revoke all on public.note_attachment_owners from public, anon, authenticated;
grant all on public.note_attachment_owners to service_role;

-- Backfill bindings for existing note attachments from tasks their uploader could edit.
insert into public.note_attachment_owners (name, task_owner_id, task_id)
select o.name, r.owner_id, r.id
from storage.objects o
join public.sync_rows r
  on r.tbl = 'tasks'
 and public.note_attachments(r.data->>'description') @> array[storage.filename(o.name)]
where o.bucket_id = 'attachments'
  and coalesce(array_length(storage.foldername(o.name), 1), 0) = 1
  and (storage.foldername(o.name))[1] = 'notes'
  and o.owner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.role_rank(public.row_role(r.owner_id, 'tasks', r.id, r.data, o.owner_id::uuid)) >= 2
on conflict do nothing;

create or replace function public.note_attachment_bind() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id = 'attachments'
     and coalesce(array_length(storage.foldername(new.name), 1), 0) = 1
     and (storage.foldername(new.name))[1] = 'notes'
     and new.owner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    insert into public.note_attachment_owners (name, task_owner_id, task_id)
    select new.name, r.owner_id, r.id
    from public.sync_rows r
    where r.tbl = 'tasks'
      and public.note_attachments(r.data->>'description') @> array[storage.filename(new.name)]
      and public.role_rank(public.row_role(r.owner_id, 'tasks', r.id, r.data, new.owner_id::uuid)) >= 2
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.note_attachment_bind() from public, anon, authenticated;
drop trigger if exists note_attachment_bind on storage.objects;
create trigger note_attachment_bind after insert on storage.objects
  for each row execute function public.note_attachment_bind();

-- Reads bind to the task(s) authorized at upload time (prevents cross-list bypass AND preserves access if uploader leaves).
-- Writes (p_min = 'editor') check editor access to a referencing task before the upload inserts the object.
create or replace function public.note_attachment_access(p_name text, p_min text, p_uploader text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(array_length(storage.foldername(p_name), 1), 0) = 1
    and (storage.foldername(p_name))[1] = 'notes'
    and case
      when p_min = 'viewer' then exists (
        select 1
        from public.note_attachment_owners a
        join public.sync_rows r
          on r.owner_id = a.task_owner_id and r.tbl = 'tasks' and r.id = a.task_id
        where a.name = p_name
          and public.note_attachments(r.data->>'description') @> array[storage.filename(p_name)]
          and public.role_rank(public.row_role(r.owner_id, 'tasks', r.id, r.data, auth.uid())) >= public.role_rank(p_min)
      )
      else exists (
        select 1
        from public.sync_rows r
        where r.tbl = 'tasks'
          and public.note_attachments(r.data->>'description') @> array[storage.filename(p_name)]
          and public.role_rank(public.row_role(r.owner_id, 'tasks', r.id, r.data, auth.uid())) >= public.role_rank(p_min)
          and (p_uploader is null or public.row_role(r.owner_id, 'tasks', r.id, r.data, p_uploader::uuid) is not null)
      )
    end;
$$;

-- Verify foldername[3] (list_id) actually belongs to share s (foldername[2]).
create or replace function public.attachment_access(p_name text, p_min text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[1] = 'share'
    and exists (
      select 1 from public.shares s
      where s.id::text = (storage.foldername(p_name))[2]
        and s.id in (select public.covering_shares(s.owner_id, 'list', (storage.foldername(p_name))[3]))
        and public.can_access(s.owner_id, (storage.foldername(p_name))[3], p_min));
$$;

-- ---------- 4. Personal keys & view_row: include 'layout' on lists ----------

create or replace function public.personal_keys(p_tbl text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_tbl
    when 'tasks' then array['tags', 'reminders', 'pinned']
    when 'lists' then array['sort_order', 'pinned', 'archived', 'tint', 'layout']
    when 'folders' then array['sort_order', 'collapsed']
    else array[]::text[] end;
$$;

create or replace function public.view_row(p_owner uuid, p_tbl text, p_id text, p_data jsonb, p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  shared boolean;
  mine jsonb;
  parent_key text := case p_tbl when 'lists' then 'folder_id' when 'folders' then 'parent_id' end;
  out jsonb := p_data;
begin
  if p_tbl not in ('folders', 'lists', 'sections', 'tasks', 'task_activity') then
    return case when p_owner = p_account then p_data end;
  end if;
  if p_owner <> p_account and public.row_role(p_owner, p_tbl, p_id, p_data, p_account) is null then
    return null;
  end if;
  if p_tbl in ('sections', 'task_activity') then return out; end if;
  shared := case p_tbl when 'folders' then public.is_shared(p_owner, 'folder', p_id)
    else public.is_shared(p_owner, 'list', public.row_list(p_owner, p_tbl, p_id, p_data)) end;
  if not shared then return out; end if;
  if p_tbl = 'tasks' then
    select t.fields into mine from public.task_personal t where t.account_id = p_account and t.owner_id = p_owner and t.task_id = p_id;
  else
    select c.fields into mine from public.container_placement c
    where c.account_id = p_account and c.owner_id = p_owner and c.kind = rtrim(p_tbl, 's') and c.container_id = p_id;
  end if;
  -- Sort order, tint and layout stay the owner's until the member sets their own.
  out := out - public.personal_keys(p_tbl) || public.pick(p_data, array['sort_order', 'tint', 'layout']) || public.personal_defaults(p_tbl) || coalesce(mine, '{}');
  -- A parent folder the account can't see: personal placement, or the top level (D140).
  if parent_key is not null and p_owner <> p_account and p_data->>parent_key is not null
     and public.container_role(p_owner, 'folder', p_data->>parent_key, p_account) is null then
    out := jsonb_set(out, array[parent_key], coalesce(mine->parent_key, 'null'));
  end if;
  return out;
end $$;

-- ---------- 5. reown_scope: include list_chats, list_messages, note_attachment_owners ----------

create or replace function public.reown_scope(p_from uuid, p_to uuid, p_snapshot jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  lists text[] := array(select jsonb_object_keys(p_snapshot->'lists'));
  folders text[] := array(select jsonb_object_keys(p_snapshot->'folders'));
begin
  if p_from = p_to then return; end if;
  update public.sync_rows r set owner_id = p_to
  where r.owner_id = p_from and r.tbl = 'task_activity' and r.data->>'task_id' in (
    select t.id from public.sync_rows t where t.owner_id = p_from and t.tbl = 'tasks' and t.list_id = any(lists));
  update public.task_comments c set owner_id = p_to
  where c.owner_id = p_from and c.task_id in (
    select t.id from public.sync_rows t where t.owner_id = p_from and t.tbl = 'tasks' and t.list_id = any(lists));
  update public.note_attachment_owners a set task_owner_id = p_to
  where a.task_owner_id = p_from and a.task_id in (
    select t.id from public.sync_rows t where t.owner_id = p_from and t.tbl = 'tasks' and t.list_id = any(lists));
  update public.list_chats c set owner_id = p_to
  where c.owner_id = p_from and c.list_id = any(lists);
  update public.list_messages m set owner_id = p_to
  where m.owner_id = p_from and m.list_id = any(lists);
  update public.sync_rows r set owner_id = p_to where r.owner_id = p_from and r.list_id = any(lists);
  update public.sync_rows r set owner_id = p_to where r.owner_id = p_from and r.tbl = 'folders' and r.id = any(folders);
  update public.task_personal t set owner_id = p_to where t.owner_id = p_from and t.task_id in (
    select r.id from public.sync_rows r where r.owner_id = p_to and r.tbl = 'tasks' and r.list_id = any(lists));
  update public.container_placement c set owner_id = p_to where c.owner_id = p_from
    and ((c.kind = 'list' and c.container_id = any(lists)) or (c.kind = 'folder' and c.container_id = any(folders)));
  update public.shares s set owner_id = p_to where s.owner_id = p_from
    and ((s.kind = 'list' and s.container_id = any(lists)) or (s.kind = 'folder' and s.container_id = any(folders)));
end $$;

-- ---------- 6. apply_scope_change: clear assignee on role downgrade, prune lost plan_blocks, clear stale sync_gone ----------

create or replace function public.apply_scope_change(p_before jsonb, p_after jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  o_before uuid := (p_before->>'owner')::uuid;
  o_after uuid := (p_after->>'owner')::uuid;
  l text;
  f text;
  was uuid[];
  now_ uuid[];
  lost uuid[];
  touched uuid[] := '{}';
begin
  for l in select jsonb_object_keys(p_before->'lists') union select jsonb_object_keys(p_after->'lists') loop
    was := coalesce(array(select jsonb_array_elements_text(p_before->'lists'->l)::uuid), '{}');
    now_ := coalesce(array(select jsonb_array_elements_text(p_after->'lists'->l)::uuid), '{}');
    lost := array(select unnest(was) except select unnest(now_));
    touched := touched || was || now_;

    if coalesce((p_after->'shared'->>l)::boolean, false) and not coalesce((p_before->'shared'->>l)::boolean, false) then
      insert into public.task_personal (account_id, owner_id, task_id, fields, version)
      select o_before, o_after, r.id, public.pick(r.data, public.personal_keys('tasks')), nextval('public.sync_version')
      from public.sync_rows r where r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l
      on conflict (account_id, owner_id, task_id) do nothing;
      update public.sync_rows r set data = r.data - public.personal_keys('tasks')
      where r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l;
    elsif coalesce((p_before->'shared'->>l)::boolean, false) and not coalesce((p_after->'shared'->>l)::boolean, false) then
      update public.sync_rows r set data = r.data || coalesce(t.fields, '{}')
      from public.task_personal t
      where r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l
        and t.account_id = o_after and t.owner_id = o_after and t.task_id = r.id;
      delete from public.task_personal t using public.sync_rows r
      where t.owner_id = o_after and t.task_id = r.id and r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l;
    end if;

    -- Clear stale tombstones for accounts that now have access to this list or its tasks.
    if array_length(now_, 1) > 0 then
      delete from public.sync_gone g
      where g.account_id = any(now_)
        and ((g.tbl = 'lists' and g.id = l)
          or (g.tbl = 'tasks' and g.id in (
            select t.id from public.sync_rows t where t.owner_id = o_after and t.tbl = 'tasks' and t.list_id = l)));
    end if;

    if array_length(lost, 1) > 0 then
      insert into public.sync_gone as g (account_id, tbl, id, version)
      select a, 'lists', l, nextval('public.sync_version') from unnest(lost) a
      on conflict (account_id, tbl, id) do update set at = now(), version = excluded.version;
      delete from public.task_personal t using public.sync_rows r
      where t.account_id = any(lost) and t.owner_id = o_after and t.task_id = r.id
        and r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l;
      delete from public.container_placement c where c.account_id = any(lost) and c.owner_id = o_after and c.kind = 'list' and c.container_id = l;
      -- Tombstone lost members' orphaned plan_blocks referencing tasks in this list.
      update public.sync_rows pb
      set data = pb.data || jsonb_build_object('deleted_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '_purged', 1),
          version = nextval('public.sync_version'),
          updated_at = now()
      where pb.owner_id = any(lost) and pb.tbl = 'plan_blocks'
        and pb.data->>'deleted_at' is null
        and pb.data->>'task_id' in (
          select t.id from public.sync_rows t where t.owner_id = o_after and t.tbl = 'tasks' and t.list_id = l);
    end if;

    -- Clear assignee_id for any member who lost access OR whose effective role dropped below editor (e.g. editor -> viewer).
    update public.sync_rows r set data = r.data || '{"assignee_id": null}'
    where r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l
      and r.data->>'assignee_id' is not null
      and public.role_rank(public.list_role(o_after, l, (r.data->>'assignee_id')::uuid)) < 2;

    update public.sync_rows r set version = nextval('public.sync_version'), updated_at = now()
    where r.owner_id = o_after and r.tbl = 'lists' and r.id = l;
    update public.sync_rows r set version = nextval('public.sync_version'), updated_at = now()
    where r.owner_id = o_after and r.tbl = 'sections' and r.list_id = l;
    update public.sync_rows r set version = v.n, updated_at = now()
    from (
      with recursive tree(id, depth) as (
        select t.id, 0 from public.sync_rows t where t.owner_id = o_after and t.tbl = 'tasks' and t.list_id = l and t.data->>'parent_id' is null
        union all
        select t.id, tree.depth + 1 from tree join public.sync_rows t
          on t.owner_id = o_after and t.tbl = 'tasks' and t.list_id = l and t.data->>'parent_id' = tree.id
        where tree.depth < 6)
      select id, nextval('public.sync_version') as n from (select id, min(depth) d from tree group by id order by d) o
    ) v
    where r.owner_id = o_after and r.tbl = 'tasks' and r.id = v.id;
    update public.sync_rows r set version = nextval('public.sync_version'), updated_at = now()
    where r.owner_id = o_after and r.tbl = 'tasks' and r.list_id = l and r.updated_at < now();
    update public.sync_rows r set version = nextval('public.sync_version'), updated_at = now()
    where r.owner_id = o_after and r.tbl = 'task_activity' and r.data->>'task_id' in (
      select t.id from public.sync_rows t where t.owner_id = o_after and t.tbl = 'tasks' and t.list_id = l);
  end loop;

  for f in select jsonb_object_keys(p_before->'folders') union select jsonb_object_keys(p_after->'folders') loop
    was := coalesce(array(select jsonb_array_elements_text(p_before->'folders'->f)::uuid), '{}');
    now_ := coalesce(array(select jsonb_array_elements_text(p_after->'folders'->f)::uuid), '{}');
    lost := array(select unnest(was) except select unnest(now_));
    touched := touched || was || now_;
    if array_length(now_, 1) > 0 then
      delete from public.sync_gone g where g.account_id = any(now_) and g.tbl = 'folders' and g.id = f;
    end if;
    if array_length(lost, 1) > 0 then
      insert into public.sync_gone as g (account_id, tbl, id, version)
      select a, 'folders', f, nextval('public.sync_version') from unnest(lost) a
      on conflict (account_id, tbl, id) do update set at = now(), version = excluded.version;
      delete from public.container_placement c where c.account_id = any(lost) and c.owner_id = o_after and c.kind = 'folder' and c.container_id = f;
    end if;
    update public.sync_rows r set version = nextval('public.sync_version'), updated_at = now()
    where r.owner_id = o_after and r.tbl = 'folders' and r.id = f;
  end loop;
  return array(select distinct unnest(touched));
end $$;

-- ---------- 7. push_shared: D135 parent lookup across (cur_owner, o), re-own note_attachment_owners, clear sync_gone ----------

create or replace function public.push_shared(me uuid, p_tbl text, p_id text, p_fields jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  f jsonb := p_fields - 'created_by' - 'completed_by' - 'actor_id';
  cur_owner uuid;
  cur jsonb;
  o uuid;
  v_role text;
  v_kind text := case p_tbl when 'folders' then 'folder' when 'lists' then 'list' end;
  parent_key text := case p_tbl when 'lists' then 'folder_id' when 'folders' then 'parent_id' when 'task_activity' then 'task_id' else 'list_id' end;
  old_parent text;
  new_parent text;
  shared boolean;
  personal jsonb;
  before jsonb;
  after jsonb;
  touched uuid[] := '{}';
  root boolean;
begin
  select r.owner_id, r.data into cur_owner, cur from public.sync_rows r
  where r.tbl = p_tbl and r.id = p_id
    and (r.owner_id = me or public.row_role(r.owner_id, r.tbl, r.id, r.data, me) is not null)
  order by r.owner_id = me desc limit 1;
  old_parent := cur->>parent_key;
  new_parent := case when f ? parent_key then f->>parent_key else old_parent end;

  if cur is null and not f ? 'id' and exists (select 1 from public.sync_rows r where r.tbl = p_tbl and r.id = p_id and r.owner_id <> me) then
    raise exception 'no_access' using errcode = '42501';
  end if;

  if p_tbl = 'task_activity' then
    o := coalesce(cur_owner, (select r.owner_id from public.sync_rows r where r.tbl = 'tasks' and r.id = new_parent
      and (r.owner_id = me or public.row_role(r.owner_id, 'tasks', r.id, r.data, me) is not null)
      order by r.owner_id = me desc limit 1), me);
    if cur is null and o <> me and exists (select 1 from public.sync_rows r where r.owner_id = o and r.tbl = p_tbl and r.id = p_id) then
      raise exception 'no_access' using errcode = '42501';
    end if;
    if cur is not null and public.role_rank(public.row_role(cur_owner, 'task_activity', p_id, cur, me)) < 2 then
      return '{}';
    end if;
    if public.role_rank(public.row_role(o, 'task_activity', p_id, coalesce(cur, '{}') || f, me)) < 2 then
      return '{}';
    end if;
    insert into public.sync_rows as r (owner_id, tbl, id, data, version)
    values (o, p_tbl, p_id, f || jsonb_build_object('actor_id', me), nextval('public.sync_version'))
    on conflict (owner_id, tbl, id) do update set data = r.data || excluded.data, version = excluded.version, updated_at = now();
    return case when o = me and not public.is_shared(o, 'list', public.row_list(o, p_tbl, p_id, f)) then '{}'
      else public.container_members(o, 'list', public.row_list(o, p_tbl, p_id, f)) end;
  end if;

  o := cur_owner;
  if new_parent is distinct from old_parent or cur_owner is null then
    if new_parent is null then
      o := coalesce(cur_owner, me);
    else
      o := public.container_owner(me, case when p_tbl in ('lists', 'folders') then 'folder' else 'list' end, new_parent);
      if o is null and exists (select 1 from public.sync_rows r where r.tbl = case when p_tbl in ('lists', 'folders') then 'folders' else 'lists' end
                               and r.id = new_parent and r.owner_id <> me) then
        raise exception 'no_access' using errcode = '42501';
      end if;
      if o is null then
        o := coalesce(cur_owner, me);
      end if;
    end if;
  end if;

  if cur is null and o <> me and exists (select 1 from public.sync_rows r where r.owner_id = o and r.tbl = p_tbl and r.id = p_id) then
    raise exception 'no_access' using errcode = '42501';
  end if;

  if cur_owner is not null and cur_owner <> me and v_kind is not null and f ? parent_key
     and (old_parent is null or public.container_role(cur_owner, 'folder', old_parent, me) is null)
     and (new_parent is null or o = me) then
    perform public.save_personal(me, cur_owner, p_tbl, p_id, jsonb_build_object(parent_key, f->parent_key));
    f := f - parent_key;
    o := cur_owner;
    new_parent := old_parent;
  end if;

  shared := case when v_kind is not null then
      public.is_shared(o, v_kind, p_id) or (new_parent is not null and public.is_shared(o, 'folder', new_parent))
    else new_parent is not null and public.is_shared(o, 'list', new_parent) end;

  if shared then
    personal := public.pick(f, public.personal_keys(p_tbl));
    perform public.save_personal(me, o, p_tbl, p_id, personal);
    f := f - public.personal_keys(p_tbl);
    if f = '{}' then return '{}'; end if;
  end if;

  v_role := case
    when o = me and cur_owner is null then 'owner'
    when v_kind is not null and cur_owner is not null then public.container_role(cur_owner, v_kind, p_id, me)
    when new_parent is null then case when o = me then 'owner' end
    else public.container_role(o, case when p_tbl in ('lists', 'folders') then 'folder' else 'list' end, new_parent, me) end;
  if public.role_rank(v_role) < 2 then
    raise exception 'read_only' using errcode = '42501';
  end if;
  if v_kind is not null and cur_owner is not null and new_parent is distinct from old_parent and new_parent is not null
     and public.role_rank(public.container_role(o, 'folder', new_parent, me)) < 2 then
    raise exception 'read_only' using errcode = '42501';
  end if;
  if cur_owner is not null and cur_owner <> me and public.role_rank(public.row_role(cur_owner, p_tbl, p_id, cur, me)) < 2 then
    raise exception 'read_only' using errcode = '42501';
  end if;

  root := v_kind is not null and cur_owner is not null and exists (
    select 1 from public.shares s where s.owner_id = cur_owner and s.kind = v_kind and s.container_id = p_id);
  if root and me <> cur_owner and (f ? 'name' or (f ? 'deleted_at' and f->>'deleted_at' is not null) or f ? parent_key) then
    raise exception 'owner_only' using errcode = '42501';
  end if;

  if p_tbl = 'tasks' then
    if (f ? 'priority' and (jsonb_typeof(f->'priority') <> 'number' or f->>'priority' not in ('0', '1', '2', '3')))
       or (f ? 'status' and (jsonb_typeof(f->'status') <> 'string' or f->>'status' not in ('open', 'done', 'wont_do'))) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if f ? 'assignee_id' and f->>'assignee_id' is not null
       and public.role_rank(public.list_role(o, new_parent, (f->>'assignee_id')::uuid)) < 2 then
      raise exception 'bad_assignee' using errcode = '23514';
    end if;
    if cur is null then
      f := f || jsonb_build_object('created_by', me);
    end if;
    if f ? 'status' then
      f := f || jsonb_build_object('completed_by', case when f->>'status' = 'done' then to_jsonb(me) else 'null'::jsonb end);
    end if;
  end if;

  -- Moving a task out of a share: its creator, its parent task's creator (which may already have moved to `o` in the same batch), or the owner (D135).
  if p_tbl = 'tasks' and cur is not null and new_parent is distinct from old_parent
     and exists (select unnest(public.container_members(cur_owner, 'list', old_parent))
                 except select unnest(public.container_members(o, 'list', new_parent)))
     and me <> cur_owner and me::text is distinct from cur->>'created_by'
     and me::text is distinct from (
       select p.data->>'created_by' from public.sync_rows p
       where p.owner_id in (cur_owner, o) and p.tbl = 'tasks' and p.id = cur->>'parent_id'
       order by p.owner_id = cur_owner desc limit 1) then
    raise exception 'only_creator_moves_out' using errcode = '42501';
  end if;

  if v_kind is not null and cur is not null and new_parent is distinct from old_parent then
    if me <> cur_owner then
      raise exception 'owner_only' using errcode = '42501';
    end if;
    if v_kind = 'folder' and new_parent is not null and public.is_shared(o, 'folder', new_parent)
       and not (o = cur_owner and old_parent is not null and public.is_shared(cur_owner, 'folder', old_parent)) then
      raise exception 'personal_folder_into_share' using errcode = '42501';
    end if;
    if o <> cur_owner and exists (select 1 from public.shares s where s.owner_id = cur_owner and s.kind = v_kind and s.container_id = p_id) then
      raise exception 'share_into_other_owner' using errcode = '42501';
    end if;
    before := public.scope_snapshot(cur_owner, v_kind, p_id);
  end if;
  if v_kind = 'folder' and new_parent is not null and (select count(*) from public.folder_chain(o, new_parent)) >= 3 then
    raise exception 'folder_too_deep' using errcode = '23514';
  end if;

  if p_tbl in ('tasks', 'sections') and cur_owner is not null and o <> cur_owner then
    if p_tbl = 'sections' then
      raise exception 'section_across_owners' using errcode = '42501';
    end if;
    update public.sync_rows r set owner_id = o, version = nextval('public.sync_version')
    where r.owner_id = cur_owner and r.tbl = 'task_activity' and r.data->>'task_id' = p_id;
    update public.sync_rows r set owner_id = o where r.owner_id = cur_owner and r.tbl = 'tasks' and r.id = p_id;
    update public.task_personal t set owner_id = o where t.owner_id = cur_owner and t.task_id = p_id;
    update public.task_comments c set owner_id = o where c.owner_id = cur_owner and c.task_id = p_id;
    update public.note_attachment_owners a set task_owner_id = o where a.task_owner_id = cur_owner and a.task_id = p_id;
  end if;

  if before is not null then
    perform public.reown_scope(cur_owner, o, before);
  end if;

  insert into public.sync_rows as r (owner_id, tbl, id, data, version)
  values (o, p_tbl, p_id, f, nextval('public.sync_version'))
  on conflict (owner_id, tbl, id) do update set data = r.data || excluded.data, version = excluded.version, updated_at = now();

  if before is not null then
    after := public.scope_snapshot(o, v_kind, p_id);
    touched := public.apply_scope_change(before, after);
  end if;

  if p_tbl = 'tasks' and cur is not null and (new_parent is distinct from old_parent or o <> cur_owner) then
    declare
      was uuid[] := public.container_members(cur_owner, 'list', old_parent);
      now_ uuid[] := public.container_members(o, 'list', new_parent);
      lost uuid[] := array(select unnest(was) except select unnest(now_));
      was_shared boolean := public.is_shared(cur_owner, 'list', old_parent);
    begin
      touched := touched || was || now_;
      if array_length(now_, 1) > 0 then
        delete from public.sync_gone g where g.account_id = any(now_) and g.tbl = 'tasks' and g.id = p_id;
      end if;
      if array_length(lost, 1) > 0 then
        insert into public.sync_gone (account_id, tbl, id, version)
        select a, 'tasks', p_id, nextval('public.sync_version') from unnest(lost) a
        on conflict (account_id, tbl, id) do update set at = now(), version = excluded.version;
        delete from public.task_personal t where t.owner_id = o and t.task_id = p_id and t.account_id = any(lost);
        update public.sync_rows r set data = r.data || '{"assignee_id": null}'
        where r.owner_id = o and r.tbl = 'tasks' and r.id = p_id and (r.data->>'assignee_id')::uuid = any(lost);
      end if;
      if not was_shared and shared then
        perform public.save_personal(me, o, 'tasks', p_id, public.pick(cur, public.personal_keys('tasks')) || coalesce(personal, '{}'));
        update public.sync_rows r set data = r.data - public.personal_keys('tasks') where r.owner_id = o and r.tbl = 'tasks' and r.id = p_id;
      elsif was_shared and not shared then
        update public.sync_rows r set data = r.data || coalesce((select t.fields from public.task_personal t
          where t.account_id = me and t.owner_id = o and t.task_id = p_id), '{}') || public.pick(f, public.personal_keys('tasks'))
        where r.owner_id = o and r.tbl = 'tasks' and r.id = p_id;
        delete from public.task_personal t where t.owner_id = o and t.task_id = p_id;
      end if;
      update public.sync_rows r set version = nextval('public.sync_version')
      where r.owner_id = o and r.tbl = 'task_activity' and r.data->>'task_id' = p_id;
    end;
  elsif shared or (cur_owner is not null and cur_owner <> me) then
    touched := touched || case when v_kind is not null then public.container_members(o, v_kind, p_id)
      else public.container_members(o, 'list', new_parent) end;
  end if;
  return touched;
end $$;

-- ---------- 8. sync_push: exclude updated_at from revival, extend D365 to calendar_events, set-delta stamps, habit _delta clamp & stamp ----------

create or replace function public.sync_push(p_device uuid, p_schema int, p_patches jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  last bigint;
  p jsonb;
  seq bigint;
  f jsonb;
  cur jsonb;
  refused jsonb := '[]';
  touched uuid[] := '{}';
  shared_tbl boolean;
  rec jsonb;
  stored jsonb;
  stamps jsonb;
  k text;
  sk text;
  stamp text;
  dropped boolean;
  revived boolean;
  aid text;
  changed boolean := false;
  mark bigint;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_schema < (select min_client_schema from public.server_meta) then
    return jsonb_build_object('error', 'update_required');
  end if;
  if jsonb_typeof(p_patches) <> 'array' or jsonb_array_length(p_patches) > 500 then
    raise exception 'bad_batch' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  if exists (select 1 from public.share_members m where m.account_id = me and m.status = 'active') then
    perform pg_advisory_xact_lock(hashtextextended('shares', 0));
  else
    perform pg_advisory_xact_lock_shared(hashtextextended('shares', 0));
    if exists (select 1 from public.share_members m where m.account_id = me and m.status = 'active') then
      perform pg_advisory_xact_lock(hashtextextended('shares', 0));
    end if;
  end if;

  insert into public.devices (owner_id, id) values (me, p_device)
  on conflict (owner_id, id) do update set last_seen = now()
  returning last_seq into last;

  <<patches>>
  for p in select value from jsonb_array_elements(p_patches) loop
    seq := (p->>'seq')::bigint;
    continue when seq is null or seq <= last;
    last := seq;
    f := p->'fields';
    shared_tbl := p->>'tbl' in ('folders', 'lists', 'sections', 'tasks', 'task_activity');
    begin
      if jsonb_typeof(f) <> 'object' or p->>'id' is null then
        raise exception 'bad_patch' using errcode = '22023';
      end if;

      select r.field_ts, r.data into rec, stored from public.sync_rows r
      where r.tbl = p->>'tbl' and r.id = p->>'id'
        and (r.owner_id = me or (shared_tbl and public.row_role(r.owner_id, r.tbl, r.id, r.data, me) is not null))
      order by r.owner_id = me desc limit 1;
      stamps := '{}';
      dropped := false;
      revived := false;
      for k in select jsonb_object_keys(f) loop
        continue when left(k, 1) = '_';
        sk := case when k = any(public.personal_keys(p->>'tbl')) then k || '@' || me::text else k end;
        stamp := public.sync_stamp(case jsonb_typeof(p->'ts') when 'object' then p->'ts'->k when 'string' then p->'ts' end, p_device);
        -- Set-deltas merge instead of replacing; stamp field_ts so older full-array writes cannot wipe newer merges,
        -- and strip stale _del_* so an older delta cannot remove elements from a newer full-array write.
        if f ? ('_add_' || k) or f ? ('_del_' || k) then
          if p ? 'ts' and (rec->>sk) collate "C" > stamp collate "C" then
            f := f - ('_del_' || k);
          else
            stamps := stamps || jsonb_build_object(sk, stamp);
          end if;
          continue;
        end if;
        if p ? 'ts' and ((rec->>sk) collate "C" > stamp collate "C"
            -- D365: a soft delete on tasks or calendar_events loses to any edit stamped after it (personal fields and updated_at don't count).
            or (k = 'deleted_at' and p->>'tbl' in ('tasks', 'calendar_events') and f->>'deleted_at' is not null and f->>'_purged' is null
                and exists (select 1 from jsonb_each_text(rec) e
                            where e.key not in ('deleted_at', 'updated_at') and strpos(e.key, '@') = 0 and e.value collate "C" > stamp collate "C"))) then
          f := f - k;
          if k = 'deleted_at' then f := f - '_purged'; end if;
          dropped := true;
        else
          stamps := stamps || jsonb_build_object(sk, stamp);
        end if;
      end loop;
      continue patches when dropped and not exists (select 1 from jsonb_object_keys(f) x where x <> '_purged');

      -- D365: an edit stamped after a soft delete brings the task or calendar event out of the Trash. A purge stays final.
      if p ? 'ts' and p->>'tbl' in ('tasks', 'calendar_events') and not f ? 'deleted_at'
         and stored->>'deleted_at' is not null and stored->>'_purged' is null then
        select max(e.value collate "C") into stamp from jsonb_each_text(stamps) e where e.key <> 'updated_at' and strpos(e.key, '@') = 0;
        if stamp collate "C" > coalesce(rec->>'deleted_at', '') collate "C" then
          f := f || jsonb_build_object('deleted_at', null);
          stamps := stamps || jsonb_build_object('deleted_at', stamp);
          revived := true;
        end if;
      end if;

      f := public.merge_sets(me, p->>'tbl', p->>'id', f);
      perform set_config('momentum.quota', case when not exists (select 1 from jsonb_object_keys(f) x where x not in ('deleted_at', '_purged'))
        and pg_column_size(f) <= 500 then 'tombstone' else 'on' end, true);
      if shared_tbl then
        mark := nextval('public.sync_version');
        touched := touched || public.push_shared(me, p->>'tbl', p->>'id', f);
        continue patches when p->>'tbl' = 'task_activity'
          and not exists (select 1 from public.sync_rows x where x.tbl = 'task_activity' and x.id = p->>'id' and x.version > mark);
      else
        if f ? '_delta' then
          select r.data into cur from public.sync_rows r where r.owner_id = me and r.tbl = p->>'tbl' and r.id = p->>'id';
          f := (f - '_delta') || jsonb_build_object('value',
            greatest(0, (case when cur is null or cur->>'deleted_at' is not null then 0 else coalesce((cur->>'value')::numeric, 0) end)
            + (f->>'_delta')::numeric));
          stamp := public.sync_stamp(case jsonb_typeof(p->'ts') when 'object' then coalesce(p->'ts'->'value', p->'ts'->'_delta') when 'string' then p->'ts' end, p_device);
          if coalesce(rec->>'value', '') collate "C" < stamp collate "C" then
            stamps := stamps || jsonb_build_object('value', stamp);
          end if;
        end if;
        insert into public.sync_rows as r (owner_id, tbl, id, data, version)
        values (me, p->>'tbl', p->>'id', f, nextval('public.sync_version'))
        on conflict (owner_id, tbl, id) do update
          set data = r.data || excluded.data, version = excluded.version, updated_at = now();
      end if;

      changed := true;

      if revived and p->>'tbl' = 'tasks' then
        aid := replace(gen_random_uuid()::text, '-', '');
        touched := touched || public.push_shared(me, 'task_activity', aid, jsonb_build_object('id', aid, 'task_id', p->>'id',
          'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'kind', 'restored',
          'detail', 'edited after it was deleted', 'deleted_at', null));
      end if;

      if stamps <> '{}' then
        update public.sync_rows r set field_ts = r.field_ts || stamps
        where (r.owner_id, r.tbl, r.id) = (
          select x.owner_id, x.tbl, x.id from public.sync_rows x
          where x.tbl = p->>'tbl' and x.id = p->>'id'
            and (x.owner_id = me or (shared_tbl and public.row_role(x.owner_id, x.tbl, x.id, x.data, me) is not null))
          order by x.owner_id = me desc limit 1);
      end if;
    exception when others then
      refused := refused || jsonb_build_object('seq', seq, 'tbl', p->>'tbl', 'id', p->>'id', 'reason', sqlerrm);
      if shared_tbl and sqlstate = '42501' then
        update public.sync_rows r set version = nextval('public.sync_version')
        where r.tbl = p->>'tbl' and r.id = p->>'id'
          and (r.owner_id = me or public.row_role(r.owner_id, r.tbl, r.id, r.data, me) is not null);
        if not found then
          insert into public.sync_gone as g (account_id, tbl, id, version)
          values (me, p->>'tbl', p->>'id', nextval('public.sync_version'))
          on conflict (account_id, tbl, id) do update set at = now(), version = excluded.version;
        end if;
      end if;
    end;
  end loop;

  update public.devices set last_seq = last, last_seen = now() where owner_id = me and id = p_device;
  perform public.ping(array(select distinct unnest(touched)));
  if changed then
    insert into public.sync_pings (account_id, at, device) values (me, now(), p_device)
    on conflict (account_id) do update set at = excluded.at, device = excluded.device;
  end if;
  return jsonb_build_object('last_seq', last, 'refused', refused,
    'now', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
end $$;

-- ---------- 9. sync_pull & my_shares: skip deleted containers/tasks in personal layer & ghost shares ----------

create or replace function public.sync_pull(p_cursor bigint, p_limit int default 1000)
returns table (tbl text, id text, data jsonb, version bigint)
language sql stable security definer set search_path = '' as $$
  with me as (select public.me() as id),
  owners as (
    select distinct s.owner_id from public.shares s join public.share_members m on m.share_id = s.id
    where m.account_id = (select id from me) and m.status = 'active' and s.owner_id <> (select id from me)),
  changed as (
    select r.owner_id, r.tbl, r.id, r.data, r.version from public.sync_rows r
    where r.owner_id = (select id from me) and r.version > p_cursor
    union all
    select r.owner_id, r.tbl, r.id, r.data, r.version from public.sync_rows r
    where r.owner_id in (select owner_id from owners) and r.version > p_cursor
      and r.tbl in ('folders', 'lists', 'sections', 'tasks', 'task_activity')),
  out as (
    select c.tbl, c.id, public.view_row(c.owner_id, c.tbl, c.id, c.data, (select id from me)) as data, c.version from changed c
    union all
    select g.tbl, g.id, jsonb_build_object('deleted_at', to_char(g.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), g.version
    from public.sync_gone g where g.account_id = (select id from me) and g.version > p_cursor
    union all
    select 'tasks', t.task_id, t.fields, t.version from public.task_personal t
    join public.sync_rows r on r.owner_id = t.owner_id and r.tbl = 'tasks' and r.id = t.task_id
    where t.account_id = (select id from me) and t.version > p_cursor
      and r.data->>'deleted_at' is null
      and public.row_role(r.owner_id, r.tbl, r.id, r.data, (select id from me)) is not null
    union all
    select c.kind || 's', c.container_id, c.fields, c.version from public.container_placement c
    join public.sync_rows r on r.owner_id = c.owner_id and r.tbl = c.kind || 's' and r.id = c.container_id
    where c.account_id = (select id from me) and c.version > p_cursor
      and r.data->>'deleted_at' is null
      and public.container_role(c.owner_id, c.kind, c.container_id, (select id from me)) is not null)
  select o.tbl, o.id, o.data, o.version from out o where o.data is not null
  order by o.version
  limit least(greatest(p_limit, 1), 1000);
$$;

create or replace function public.my_shares()
returns table (share_id uuid, owner_id uuid, kind text, container_id text, name text, role text, status text, members int)
language sql stable security definer set search_path = '' as $$
  select s.id, s.owner_id, s.kind, s.container_id, r.data->>'name', m.role, m.status,
    (select count(*)::int from public.share_members x where x.share_id = s.id and x.status = 'active')
  from public.share_members m
  join public.shares s on s.id = m.share_id
  join public.sync_rows r on r.owner_id = s.owner_id and r.tbl = s.kind || 's' and r.id = s.container_id
  where m.account_id = public.me()
    and r.data->>'deleted_at' is null;
$$;

-- ---------- 10. server_write: route lists/folders/sections through push_shared, clamp _delta, scope list name ----------

create or replace function public.server_write(p_account uuid, p_tbl text, p_id text, p_fields jsonb,
  p_source jsonb default null, p_batch text default null, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f jsonb := p_fields;
  cur jsonb;
  stamps jsonb;
  logged boolean := p_tbl = 'tasks' and p_source is not null;
  before jsonb;
  after jsonb;
  after_owner uuid;
  changes jsonb;
  cols text[];
  v_kind text;
  v_detail text := '';
  aid text;
begin
  if p_tbl not in ('tasks', 'tags', 'habit_checkins', 'task_activity', 'lists', 'folders', 'sections', 'habits', 'calendar_events') then
    raise exception 'bad_table' using errcode = '22023';
  end if;
  if p_source is not null and (jsonb_typeof(p_source) <> 'object' or jsonb_typeof(p_source->'kind') <> 'string') then
    raise exception 'bad_source' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(
      case when x = any(public.personal_keys(p_tbl)) then x || '@' || p_account::text else x end,
      public.sync_stamp(null, '00000000-0000-0000-0000-000000000000')), '{}')
    into stamps from jsonb_object_keys(f) as x where left(x, 1) <> '_';
  perform pg_advisory_xact_lock(hashtextextended(p_account::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('shares', 0));
  if p_tbl in ('folders', 'lists', 'sections', 'tasks', 'task_activity') then
    if logged then
      select x.data into before from public.sync_rows x
      where x.tbl = 'tasks' and x.id = p_id
        and (x.owner_id = p_account or public.row_role(x.owner_id, x.tbl, x.id, x.data, p_account) is not null)
      order by x.owner_id = p_account desc limit 1;
    end if;
    perform public.ping(public.push_shared(p_account, p_tbl, p_id, f));
    update public.sync_rows r set field_ts = r.field_ts || case
      when p_tbl = 'lists' and r.owner_id <> p_account then stamps - 'folder_id'
      when p_tbl = 'folders' and r.owner_id <> p_account then stamps - 'parent_id'
      else stamps end
    where r.tbl = p_tbl and r.id = p_id and r.owner_id = (
      select x.owner_id from public.sync_rows x
      where x.tbl = p_tbl and x.id = p_id
        and (x.owner_id = p_account or public.row_role(x.owner_id, x.tbl, x.id, x.data, p_account) is not null)
      order by x.owner_id = p_account desc limit 1);
  else
    if f ? '_delta' then
      select r.data into cur from public.sync_rows r where r.owner_id = p_account and r.tbl = p_tbl and r.id = p_id;
      f := (f - '_delta') || jsonb_build_object('value',
        greatest(0, (case when cur is null or cur->>'deleted_at' is not null then 0 else coalesce((cur->>'value')::numeric, 0) end)
        + (f->>'_delta')::numeric));
      stamps := stamps || jsonb_build_object('value', public.sync_stamp(null, '00000000-0000-0000-0000-000000000000'));
    end if;
    insert into public.sync_rows as r (owner_id, tbl, id, data, version, field_ts)
    values (p_account, p_tbl, p_id, f, nextval('public.sync_version'), stamps)
    on conflict (owner_id, tbl, id) do update
      set data = r.data || excluded.data, version = excluded.version, updated_at = now(), field_ts = r.field_ts || excluded.field_ts;
  end if;

  if logged then
    select x.owner_id, x.data into after_owner, after from public.sync_rows x
    where x.tbl = 'tasks' and x.id = p_id
      and (x.owner_id = p_account or public.row_role(x.owner_id, x.tbl, x.id, x.data, p_account) is not null)
    order by x.owner_id = p_account desc limit 1;
    if after is not null then
      select coalesce(jsonb_agg(jsonb_build_object('field', k, 'before', public.log_cut(before->k), 'after', public.log_cut(after->k))
          || case when public.log_cut(before->k) <> coalesce(before->k, 'null') or public.log_cut(after->k) <> coalesce(after->k, 'null')
               then '{"truncated": true}'::jsonb else '{}'::jsonb end order by k), '[]')
        into changes
      from jsonb_object_keys(f) as k
      where before is not null and left(k, 1) <> '_' and k not in ('id', 'created_at', 'updated_at', 'sort_order')
        and coalesce(before->k, 'null') <> coalesce(after->k, 'null');
      cols := array(select c->>'field' from jsonb_array_elements(changes) c);
      v_kind := case
        when before is null then 'created'
        when 'deleted_at' = any(cols) then case when after->>'deleted_at' is null then 'restored' else 'deleted' end
        when 'status' = any(cols) then case after->>'status' when 'done' then 'completed' when 'wont_do' then 'wont_do' else 'reopened' end
        when 'list_id' = any(cols) then 'moved'
        when 'title' = any(cols) then 'renamed'
        when cols && array['due_date', 'start_at', 'end_at', 'someday'] then 'scheduled'
        when 'priority' = any(cols) then 'priority'
        when 'description' = any(cols) then 'notes'
        when 'tags' = any(cols) then 'tags'
        when 'section_id' = any(cols) then 'section'
        else 'edited' end;
      v_detail := case v_kind
        when 'renamed' then coalesce(after->>'title', '')
        when 'moved' then coalesce((select l.data->>'name' from public.sync_rows l where l.owner_id = after_owner and l.tbl = 'lists' and l.id = after->>'list_id' limit 1), '')
        when 'priority' then case after->>'priority' when '1' then 'Low' when '2' then 'Medium' when '3' then 'High' else 'None' end
        else '' end;
      if before is null or changes <> '[]'::jsonb then
        aid := replace(gen_random_uuid()::text, '-', '');
        perform public.ping(public.push_shared(p_account, 'task_activity', aid, jsonb_build_object('id', aid, 'task_id', p_id,
          'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'kind', v_kind, 'detail', v_detail,
          'source', p_source::text, 'batch_id', coalesce(nullif(p_batch, ''), aid), 'changes', changes::text,
          'reason', nullif(left(btrim(p_reason), 200), ''), 'undone_at', null, 'deleted_at', null)));
      end if;
    end if;
  end if;
  perform public.ping_all(p_account);
end $$;

-- ---------- 11. touch_presence: 30s cooldown to prevent Realtime broadcast amplification ----------

create or replace function public.touch_presence() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
begin
  if not coalesce((select p.share_presence from public.profiles p where p.id = me), true) then return; end if;
  insert into public.presence as x (account_id, seen_at) values (me, now())
  on conflict (account_id) do update set seen_at = now()
  where x.seen_at < now() - interval '30 seconds';
end $$;

-- ---------- 12. purge_deleted: preserve _purged and use note_attachment_owners ----------

create or replace function public.purge_deleted() returns void
language plpgsql security definer set search_path = '' as $$
declare
  gone uuid;
  mine text[];
  keep text[] := array['deleted_at', '_purged', 'list_id', 'folder_id', 'parent_id', 'task_id'];
begin
  for gone in select d.owner_id from public.account_deletions d where d.requested_at < now() - interval '7 days' loop
    select coalesce(array_agg(s.id::text), '{}') into mine from public.shares s where s.owner_id = gone;
    perform public.pass_on_shares(gone);
    insert into public.storage_purge (bucket, name)
      select 'backups', o.name from storage.objects o
      where o.bucket_id = 'backups' and (storage.foldername(o.name))[1] = gone::text
      on conflict do nothing;
    with r as (delete from public.reports where user_id = gone returning screenshot_path)
    insert into public.storage_purge (bucket, name) select 'reports', screenshot_path from r where screenshot_path is not null
      on conflict do nothing;
    delete from auth.users where id = gone;
    insert into public.storage_purge (bucket, name)
      select 'attachments', o.name from storage.objects o
      where o.bucket_id = 'attachments' and (
        ((storage.foldername(o.name))[1] = 'share' and (storage.foldername(o.name))[2] = any(mine)
          and not exists (select 1 from public.shares s where s.id::text = (storage.foldername(o.name))[2]))
        or ((storage.foldername(o.name))[1] = 'notes' and o.owner_id = gone::text
          and not exists (
            select 1 from public.note_attachment_owners a
            join public.sync_rows r on r.owner_id = a.task_owner_id and r.tbl = 'tasks' and r.id = a.task_id
            where a.name = o.name
              and public.note_attachments(r.data->>'description') @> array[storage.filename(o.name)])))
      on conflict do nothing;
  end loop;
  update public.sync_rows set data = public.pick(data, keep)
  where data->>'deleted_at' ~ '^\d{4}-\d\d-\d\dT'
    and public.try_instant(data->>'deleted_at') < now() - interval '30 days'
    and data <> public.pick(data, keep);
end $$;

-- ---------- 13. task_comments limit, revoke_agent approvals cleanup, agent_task_activity filter RPC ----------

create or replace function public.task_comments(p_task text)
returns table (id uuid, author_id uuid, handle text, display_name text, avatar text, body text, created_at timestamptz, edited_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.author_id, r.handle, r.display_name, r.avatar, r.body, r.created_at, r.edited_at, r.mine
  from (
    select c.id, c.author_id, p.handle::text as handle, p.display_name, p.avatar, c.body, c.created_at, c.edited_at, c.author_id = public.me() as mine
    from public.task_comments c
    left join public.profiles p on p.id = c.author_id
    where c.owner_id = public.comment_owner(p_task, 'viewer') and c.task_id = p_task and c.deleted_at is null
      and (c.author_id = public.me() or not public.is_blocked(c.author_id, public.me()))
    order by c.created_at desc, c.id desc
    limit 500
  ) r
  order by r.created_at, r.id;
$$;

create or replace function public.revoke_agent(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.agent_approvals where account_id = auth.uid() and grant_id = p_id::text;
  delete from public.agent_grants where id = p_id and account_id = auth.uid();
$$;

-- Filtered created-activity lookup for agentTools.labelled() instead of scanning all task_activity rows.
create or replace function public.agent_task_activity(p_account uuid, p_task_ids text[])
returns table (id text, data jsonb)
language sql stable security definer set search_path = '' as $$
  with owners as (
    select distinct s.owner_id from public.shares s join public.share_members m on m.share_id = s.id
    where m.account_id = p_account and m.status = 'active' and s.owner_id <> p_account),
  rows as (
    select r.id, r.data from public.sync_rows r
    where r.owner_id = p_account and r.tbl = 'task_activity'
      and r.data->>'task_id' = any(p_task_ids) and r.data->>'kind' = 'created'
    union all
    select r.id, public.view_row(r.owner_id, r.tbl, r.id, r.data, p_account) as data
    from public.sync_rows r
    where r.owner_id in (select owner_id from owners) and r.tbl = 'task_activity'
      and r.data->>'task_id' = any(p_task_ids) and r.data->>'kind' = 'created')
  select x.id, x.data from rows x
  where x.data is not null
  order by x.id;
$$;
revoke all on function public.agent_task_activity(uuid, text[]) from public, anon, authenticated;
grant execute on function public.agent_task_activity(uuid, text[]) to service_role;
