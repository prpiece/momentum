-- Learn durations (PLAN D373). Records sync as jsonb (sync_rows.data), so the new task field `actual_min` (minutes
-- entered by hand as the time a task really took) and focus_sessions field `confirmed` (the user kept or trimmed a
-- long session) need no column or check here: the server stores whatever fields a client sends, as it did for
-- `assignee_id`. The learned figure is never stored; clients recompute it from tasks and sessions.
-- min_client_schema stays: an older app ignores the two fields and keeps them when it round-trips a row.

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 30;
