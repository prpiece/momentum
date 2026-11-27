-- Auto-plan blocks sync (auto-scheduler spec, PLAN D369). Records sync as jsonb, so the new table needs only
-- the table check, as calendar_subscriptions did (20261114000000_v13_columns.sql).
-- A block is personal: each account plans its own working hours and calendar, so a block of a task in a
-- shared list stays in the planner's own namespace. plan_blocks is not a shared table in sync_push/sync_pull
-- (push_shared, row_role), so sync_rows_own_read and sync_pull's owner filter keep it owner-only.
-- min_client_schema stays: older apps never send or apply the table (they skip tables they don't have).
alter table public.sync_rows drop constraint sync_rows_tbl_check;
alter table public.sync_rows add constraint sync_rows_tbl_check check (tbl in (
  'folders', 'lists', 'sections', 'tags', 'tasks', 'task_activity', 'calendar_events', 'habit_groups',
  'habits', 'habit_checkins', 'focus_sessions', 'rest_days', 'celebrations', 'settings', 'calendar_subscriptions',
  'plan_blocks'));

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 26;
