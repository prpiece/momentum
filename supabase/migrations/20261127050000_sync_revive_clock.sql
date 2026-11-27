-- D365: offline edits that merge cleanly (docs/specs/2026-11-27-roadmap/offline-merge.md).
--
-- 1. Delete against edit, for tasks. A soft delete (deleted_at without _purged) applies only when its stamp is later
--    than every other field stamp on the record. An edit stamped later than the delete brings a trashed task back:
--    the patch also clears deleted_at, and a task_activity row (kind 'restored') records it once.
--    A purge (_purged, D333) stays final: the data keeps the marker and every device drops the task.
-- 2. The push reply carries the server's time (`now`), so a device can learn its clock error and correct the
--    stamps it sends. Older clients ignore the key. The 5-minute clamp in sync_stamp stays.
-- Bumps schema_version to 25 (D289).

/* As in 20261118030000_sync_quota.sql, plus delete against edit and `now` in the reply. */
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
  rec jsonb;               -- the record's stored field stamps
  stored jsonb;            -- the record's stored data
  stamps jsonb;            -- this patch's stamps for the fields it writes
  k text;
  sk text;
  stamp text;
  dropped boolean;
  revived boolean;
  aid text;
  changed boolean := false;
  mark bigint;             -- a version taken before a shared write: newer means the write landed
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
  -- Shared records take the global lock exclusively; accounts in no share take it in shared mode (SYNC-16).
  -- ponytail: one lock for every share; per-share locks if members' pushes queue up.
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

      -- SYNC-11: keep each field's newest edit. The record as this account sees it: its own, or a shared one.
      select r.field_ts, r.data into rec, stored from public.sync_rows r
      where r.tbl = p->>'tbl' and r.id = p->>'id'
        and (r.owner_id = me or (shared_tbl and public.row_role(r.owner_id, r.tbl, r.id, r.data, me) is not null))
      order by r.owner_id = me desc limit 1;
      stamps := '{}';
      dropped := false;
      revived := false;
      for k in select jsonb_object_keys(f) loop
        -- Markers and deltas aren't fields; a set sent with its deltas merges (SYNC-08) instead of replacing.
        continue when left(k, 1) = '_' or f ? ('_add_' || k) or f ? ('_del_' || k);
        sk := case when k = any(public.personal_keys(p->>'tbl')) then k || '@' || me::text else k end;
        stamp := public.sync_stamp(case jsonb_typeof(p->'ts') when 'object' then p->'ts'->k when 'string' then p->'ts' end, p_device);
        if p ? 'ts' and ((rec->>sk) collate "C" > stamp collate "C"
            -- D365: a task's soft delete loses to any edit stamped after it (personal fields don't count).
            or (k = 'deleted_at' and p->>'tbl' = 'tasks' and f->>'deleted_at' is not null and f->>'_purged' is null
                and exists (select 1 from jsonb_each_text(rec) e
                            where e.key <> 'deleted_at' and strpos(e.key, '@') = 0 and e.value collate "C" > stamp collate "C"))) then
          f := f - k;
          -- A delete that lost to a newer restore takes its purge marker with it.
          if k = 'deleted_at' then f := f - '_purged'; end if;
          dropped := true;
        else
          stamps := stamps || jsonb_build_object(sk, stamp);
        end if;
      end loop;
      continue patches when dropped and not exists (select 1 from jsonb_object_keys(f) x where x <> '_purged');

      -- D365: an edit stamped after a soft delete brings the task out of the Trash. A purge stays final.
      if p ? 'ts' and p->>'tbl' = 'tasks' and not f ? 'deleted_at'
         and stored->>'deleted_at' is not null and stored->>'_purged' is null then
        select max(e.value collate "C") into stamp from jsonb_each_text(stamps) e where strpos(e.key, '@') = 0;
        if stamp collate "C" > coalesce(rec->>'deleted_at', '') collate "C" then
          f := f || jsonb_build_object('deleted_at', null);
          stamps := stamps || jsonb_build_object('deleted_at', stamp);
          revived := true;
        end if;
      end if;

      f := public.merge_sets(me, p->>'tbl', p->>'id', f);
      -- The quota trigger (sync_usage_track) refuses growth past a cap while this is on, except for a tombstone.
      perform set_config('momentum.quota', case when not exists (select 1 from jsonb_object_keys(f) x where x not in ('deleted_at', '_purged'))
        and pg_column_size(f) <= 500 then 'tombstone' else 'on' end, true);
      if shared_tbl then
        mark := nextval('public.sync_version');
        touched := touched || public.push_shared(me, p->>'tbl', p->>'id', f);
        -- push_shared drops a viewer's activity silently. Nothing was written, so leave no stamp, change or ping either.
        continue patches when p->>'tbl' = 'task_activity'
          and not exists (select 1 from public.sync_rows x where x.tbl = 'task_activity' and x.id = p->>'id' and x.version > mark);
      else
        if f ? '_delta' then
          select r.data into cur from public.sync_rows r where r.owner_id = me and r.tbl = p->>'tbl' and r.id = p->>'id';
          f := (f - '_delta') || jsonb_build_object('value',
            (case when cur is null or cur->>'deleted_at' is not null then 0 else coalesce((cur->>'value')::numeric, 0) end)
            + (f->>'_delta')::numeric);
        end if;
        insert into public.sync_rows as r (owner_id, tbl, id, data, version)
        values (me, p->>'tbl', p->>'id', f, nextval('public.sync_version'))
        on conflict (owner_id, tbl, id) do update
          set data = r.data || excluded.data, version = excluded.version, updated_at = now();
      end if;

      changed := true;

      -- The one-line note in the task's activity, written where the task lives (push_shared places it).
      if revived then
        aid := replace(gen_random_uuid()::text, '-', '');
        touched := touched || public.push_shared(me, 'task_activity', aid, jsonb_build_object('id', aid, 'task_id', p->>'id',
          'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'kind', 'restored',
          'detail', 'edited after it was deleted', 'deleted_at', null));
      end if;

      -- Stamp the record where it is now (a create or a move into a share lands in another namespace).
      -- ponytail: a record that moved namespaces starts over with only this patch's stamps.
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
      -- Refused for the account's role: send the server's copy back, or take back a record it made.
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
  -- SYNC-15: wake this account's other devices; the pushing device knows its own id and skips the echo.
  if changed then
    insert into public.sync_pings (account_id, at, device) values (me, now(), p_device)
    on conflict (account_id) do update set at = excluded.at, device = excluded.device;
  end if;
  -- D365: the server's time, for the device's clock offset.
  return jsonb_build_object('last_seq', last, 'refused', refused,
    'now', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
end $$;

update public.server_meta set schema_version = 25;
