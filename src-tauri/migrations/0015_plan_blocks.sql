-- Auto-plan blocks (auto-scheduler spec, PLAN D368, D369): where the planner put each open task with a Duration.
-- One row per placed stretch; a split task has several (chunk 1..chunks). Times are UTC instants. occurrence_key
-- names an occurrence of a repeating task (null otherwise). A replan writes all its blocks under a new, higher
-- revision, then deletes the older ones; readers show only the highest revision, so a half-written or concurrent
-- replan never shows a mix. Derived data: the plan can be rebuilt from tasks and events, so backups leave it out.
-- Triggers generated: node scripts/sync-triggers.mjs 14 <this file's CREATE TABLE>.
CREATE TABLE plan_blocks (
  id             TEXT PRIMARY KEY,
  task_id        TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  occurrence_key TEXT,
  chunk          INTEGER NOT NULL CHECK (chunk >= 1),
  chunks         INTEGER NOT NULL CHECK (chunks >= chunk),
  start_at       TEXT NOT NULL,
  end_at         TEXT NOT NULL CHECK (end_at > start_at),
  revision       INTEGER NOT NULL
);
CREATE INDEX plan_blocks_task ON plan_blocks(task_id);

CREATE TRIGGER sync_ins_plan_blocks AFTER INSERT ON plan_blocks WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('plan_blocks', NEW.id, json_object('id', NEW.id, 'task_id', NEW.task_id, 'occurrence_key', NEW.occurrence_key, 'chunk', NEW.chunk, 'chunks', NEW.chunks, 'start_at', NEW.start_at, 'end_at', NEW.end_at, 'revision', NEW.revision, 'deleted_at', NULL), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

CREATE TRIGGER sync_upd_plan_blocks AFTER UPDATE ON plan_blocks WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at)
  SELECT 'plan_blocks', NEW.id, f, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM (SELECT json_group_object(k, v) AS f FROM (
      SELECT 'id' AS k, NEW.id AS v WHERE OLD.id IS NOT NEW.id
      UNION ALL SELECT 'task_id' AS k, NEW.task_id AS v WHERE OLD.task_id IS NOT NEW.task_id
      UNION ALL SELECT 'occurrence_key' AS k, NEW.occurrence_key AS v WHERE OLD.occurrence_key IS NOT NEW.occurrence_key
      UNION ALL SELECT 'chunk' AS k, NEW.chunk AS v WHERE OLD.chunk IS NOT NEW.chunk
      UNION ALL SELECT 'chunks' AS k, NEW.chunks AS v WHERE OLD.chunks IS NOT NEW.chunks
      UNION ALL SELECT 'start_at' AS k, NEW.start_at AS v WHERE OLD.start_at IS NOT NEW.start_at
      UNION ALL SELECT 'end_at' AS k, NEW.end_at AS v WHERE OLD.end_at IS NOT NEW.end_at
      UNION ALL SELECT 'revision' AS k, NEW.revision AS v WHERE OLD.revision IS NOT NEW.revision)) WHERE f <> '{}';
END;

CREATE TRIGGER sync_del_plan_blocks AFTER DELETE ON plan_blocks WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('plan_blocks', OLD.id, json_object('deleted_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
