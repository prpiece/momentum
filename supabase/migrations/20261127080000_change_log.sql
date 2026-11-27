-- The change log (agent-activity-log spec, PLAN D371). Records sync as jsonb, so task_activity's new fields (source,
-- batch_id, changes, reason, undone_at; the server already stamps actor_id) need no table change: devices write them.
-- What changes is the server's own write path. `server_write` takes the change's source (a ChangeSource object), its
-- batch id and an optional reason. With a source, a task write also writes its entry in the same transaction, diffed
-- from the stored row as the device diffs it (src/domain/changeHistory.ts): only changed columns, bookkeeping columns
-- left out, text cut at 2,000 characters (and marked, so it can't be put back). Callers without a source (older Edge
-- Functions during a deploy) write as before, unlogged. min_client_schema stays: older apps drop the fields they
-- don't have and keep syncing; their entries arrive without the fields and read as text.

drop function public.server_write(uuid, text, text, jsonb);

/** A logged value: strings past 2,000 characters are cut (the task itself isn't). */
create function public.log_cut(v jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when v is null then 'null'::jsonb
    when jsonb_typeof(v) = 'string' and length(v #>> '{}') > 2000 then to_jsonb(left(v #>> '{}', 2000))
    else v end
$$;

/* As in 20261118110000_server_write_stamps.sql, plus the change-log entry. */
create function public.server_write(p_account uuid, p_tbl text, p_id text, p_fields jsonb,
  p_source jsonb default null, p_batch text default null, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f jsonb := p_fields;
  cur jsonb;
  stamps jsonb;
  logged boolean := p_tbl = 'tasks' and p_source is not null;
  before jsonb;
  after jsonb;
  changes jsonb;
  cols text[];
  v_kind text;
  v_detail text := '';
  aid text;
begin
  if p_tbl not in ('tasks', 'tags', 'habit_checkins', 'task_activity') then
    raise exception 'bad_table' using errcode = '22023';
  end if;
  if p_source is not null and (jsonb_typeof(p_source) <> 'object' or jsonb_typeof(p_source->'kind') <> 'string') then
    raise exception 'bad_source' using errcode = '22023';
  end if;
  -- The fields written (markers and deltas aren't fields), as sync_push stamps them.
  select coalesce(jsonb_object_agg(
      case when x = any(public.personal_keys(p_tbl)) then x || '@' || p_account::text else x end,
      public.sync_stamp(null, '00000000-0000-0000-0000-000000000000')), '{}')
    into stamps from jsonb_object_keys(f) as x where left(x, 1) <> '_';
  -- The same two locks, in the same order, as sync_push.
  perform pg_advisory_xact_lock(hashtextextended(p_account::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('shares', 0));
  if p_tbl in ('tasks', 'task_activity') then
    -- The task as stored before the write: the account's own, or a shared one it can reach.
    if logged then
      select x.data into before from public.sync_rows x
      where x.tbl = 'tasks' and x.id = p_id
        and (x.owner_id = p_account or public.row_role(x.owner_id, x.tbl, x.id, x.data, p_account) is not null)
      order by x.owner_id = p_account desc limit 1;
    end if;
    perform public.ping(public.push_shared(p_account, p_tbl, p_id, f));
    -- Stamp the record where it lives now: the account's own, or a shared one it can reach.
    update public.sync_rows r set field_ts = r.field_ts || stamps
    where r.tbl = p_tbl and r.id = p_id and r.owner_id = (
      select x.owner_id from public.sync_rows x
      where x.tbl = p_tbl and x.id = p_id
        and (x.owner_id = p_account or public.row_role(x.owner_id, x.tbl, x.id, x.data, p_account) is not null)
      order by x.owner_id = p_account desc limit 1);
  else
    if f ? '_delta' then
      select r.data into cur from public.sync_rows r where r.owner_id = p_account and r.tbl = p_tbl and r.id = p_id;
      f := (f - '_delta') || jsonb_build_object('value',
        (case when cur is null or cur->>'deleted_at' is not null then 0 else coalesce((cur->>'value')::numeric, 0) end)
        + (f->>'_delta')::numeric);
    end if;
    insert into public.sync_rows as r (owner_id, tbl, id, data, version, field_ts)
    values (p_account, p_tbl, p_id, f, nextval('public.sync_version'), stamps)
    on conflict (owner_id, tbl, id) do update
      set data = r.data || excluded.data, version = excluded.version, updated_at = now(), field_ts = r.field_ts || excluded.field_ts;
  end if;

  -- D371: the entry, from the stored row after the write. Nothing changed, nothing logged.
  if logged then
    select x.data into after from public.sync_rows x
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
      -- The one line older apps show.
      v_detail := case v_kind
        when 'renamed' then coalesce(after->>'title', '')
        when 'moved' then coalesce((select l.data->>'name' from public.sync_rows l where l.tbl = 'lists' and l.id = after->>'list_id' limit 1), '')
        when 'priority' then case after->>'priority' when '1' then 'Low' when '2' then 'Medium' when '3' then 'High' else 'None' end
        else '' end;
      if before is null or changes <> '[]'::jsonb then
        aid := replace(gen_random_uuid()::text, '-', '');
        -- push_shared places it where the task lives and stamps actor_id.
        perform public.ping(public.push_shared(p_account, 'task_activity', aid, jsonb_build_object('id', aid, 'task_id', p_id,
          'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'kind', v_kind, 'detail', v_detail,
          'source', p_source::text, 'batch_id', coalesce(nullif(p_batch, ''), aid), 'changes', changes::text,
          'reason', nullif(left(btrim(p_reason), 200), ''), 'undone_at', null, 'deleted_at', null)));
      end if;
    end if;
  end if;
  perform public.ping_all(p_account);
end $$;

revoke all on function public.server_write(uuid, text, text, jsonb, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.log_cut(jsonb) from public, anon, authenticated;
grant execute on function public.server_write(uuid, text, text, jsonb, jsonb, text, text) to service_role;

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 28;
