-- The change log (agent-activity-log spec, PLAN D371): task_activity entries carry who or what made the change
-- (source, JSON), the account the server stamped (actor_id, set by the server only), the batch one action wrote
-- (batch_id), each changed column's before and after (changes, JSON), an optional reason and when it was undone.
-- Entries from older apps have none of these and stay read-only. Triggers regenerated:
-- node scripts/sync-triggers.mjs 15 <this file's ALTERs>.
ALTER TABLE task_activity ADD COLUMN source TEXT;
ALTER TABLE task_activity ADD COLUMN actor_id TEXT;
ALTER TABLE task_activity ADD COLUMN batch_id TEXT;
ALTER TABLE task_activity ADD COLUMN changes TEXT;
ALTER TABLE task_activity ADD COLUMN reason TEXT;
ALTER TABLE task_activity ADD COLUMN undone_at TEXT;
CREATE INDEX task_activity_at ON task_activity(at);

DROP TRIGGER sync_ins_task_activity;
DROP TRIGGER sync_upd_task_activity;
DROP TRIGGER sync_del_task_activity;

CREATE TRIGGER sync_ins_task_activity AFTER INSERT ON task_activity WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('task_activity', NEW.id, json_object('id', NEW.id, 'task_id', NEW.task_id, 'at', NEW.at, 'kind', NEW.kind, 'detail', NEW.detail, 'source', NEW.source, 'actor_id', NEW.actor_id, 'batch_id', NEW.batch_id, 'changes', NEW.changes, 'reason', NEW.reason, 'undone_at', NEW.undone_at, 'deleted_at', NULL), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

CREATE TRIGGER sync_upd_task_activity AFTER UPDATE ON task_activity WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at)
  SELECT 'task_activity', NEW.id, f, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM (SELECT json_group_object(k, v) AS f FROM (
      SELECT 'id' AS k, NEW.id AS v WHERE OLD.id IS NOT NEW.id
      UNION ALL SELECT 'task_id' AS k, NEW.task_id AS v WHERE OLD.task_id IS NOT NEW.task_id
      UNION ALL SELECT 'at' AS k, NEW.at AS v WHERE OLD.at IS NOT NEW.at
      UNION ALL SELECT 'kind' AS k, NEW.kind AS v WHERE OLD.kind IS NOT NEW.kind
      UNION ALL SELECT 'detail' AS k, NEW.detail AS v WHERE OLD.detail IS NOT NEW.detail
      UNION ALL SELECT 'source' AS k, NEW.source AS v WHERE OLD.source IS NOT NEW.source
      UNION ALL SELECT 'actor_id' AS k, NEW.actor_id AS v WHERE OLD.actor_id IS NOT NEW.actor_id
      UNION ALL SELECT 'batch_id' AS k, NEW.batch_id AS v WHERE OLD.batch_id IS NOT NEW.batch_id
      UNION ALL SELECT 'changes' AS k, NEW.changes AS v WHERE OLD.changes IS NOT NEW.changes
      UNION ALL SELECT 'reason' AS k, NEW.reason AS v WHERE OLD.reason IS NOT NEW.reason
      UNION ALL SELECT 'undone_at' AS k, NEW.undone_at AS v WHERE OLD.undone_at IS NOT NEW.undone_at)) WHERE f <> '{}';
END;

CREATE TRIGGER sync_del_task_activity AFTER DELETE ON task_activity WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('task_activity', OLD.id, json_object('deleted_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
