-- Study mode (study-mode spec, PLAN D374). Bumps schema_version to 31.
--
-- `study` (the plan: JSON text, or null) and `generated_from` (the exam or assignment whose plan made a session)
-- are new nullable fields on `tasks` rows. Synced rows are jsonb in sync_rows (ADR 0005) with per-field
-- last-writer-wins stamps (SYNC-11), so the fields need no column or function change: sync_push merges and stamps
-- whatever keys a patch carries, and shared lists carry them like any other field. min_client_schema stays: an older app ignores the two fields
-- and keeps syncing, though it would show generated sessions as plain tasks.

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 31;
