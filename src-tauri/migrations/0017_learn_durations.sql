-- Learn durations (PLAN D373): a hand-entered actual time on a task, and a mark on a focus session the user kept or trimmed
-- so the long-session check stops asking. Both sync. Triggers regenerated: node scripts/sync-triggers.mjs 16 <these ALTERs>.
ALTER TABLE tasks ADD COLUMN actual_min INTEGER;
ALTER TABLE focus_sessions ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0;

DROP TRIGGER sync_ins_tasks;
DROP TRIGGER sync_upd_tasks;
DROP TRIGGER sync_del_tasks;

CREATE TRIGGER sync_ins_tasks AFTER INSERT ON tasks WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('tasks', NEW.id, json_object('id', NEW.id, 'title', NEW.title, 'description', NEW.description, 'list_id', NEW.list_id, 'parent_id', NEW.parent_id, 'section_id', NEW.section_id, 'status', NEW.status, 'priority', NEW.priority, 'due_date', NEW.due_date, 'start_at', NEW.start_at, 'end_at', NEW.end_at, 'rrule', NEW.rrule, 'exdates', NEW.exdates, 'recurrence_parent_id', NEW.recurrence_parent_id, 'tags', NEW.tags, 'checklist', NEW.checklist, 'reminders', NEW.reminders, 'sort_order', NEW.sort_order, 'pinned', NEW.pinned, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at, 'completed_at', NEW.completed_at, 'deleted_at', NEW.deleted_at, 'deadline', NEW.deadline, 'duration_min', NEW.duration_min, 'someday', NEW.someday, 'waiting', NEW.waiting, 'rrule_tz', NEW.rrule_tz, 'assignee_id', NEW.assignee_id, 'actual_min', NEW.actual_min, '_purged', NULL), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

CREATE TRIGGER sync_upd_tasks AFTER UPDATE ON tasks WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at)
  SELECT 'tasks', NEW.id, f, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM (SELECT json_group_object(k, CASE WHEN substr(k, 1, 5) IN ('_add_', '_del_') THEN json(v) ELSE v END) AS f FROM (
      SELECT 'id' AS k, NEW.id AS v WHERE OLD.id IS NOT NEW.id
      UNION ALL SELECT 'title' AS k, NEW.title AS v WHERE OLD.title IS NOT NEW.title
      UNION ALL SELECT 'description' AS k, NEW.description AS v WHERE OLD.description IS NOT NEW.description
      UNION ALL SELECT 'list_id' AS k, NEW.list_id AS v WHERE OLD.list_id IS NOT NEW.list_id
      UNION ALL SELECT 'parent_id' AS k, NEW.parent_id AS v WHERE OLD.parent_id IS NOT NEW.parent_id
      UNION ALL SELECT 'section_id' AS k, NEW.section_id AS v WHERE OLD.section_id IS NOT NEW.section_id
      UNION ALL SELECT 'status' AS k, NEW.status AS v WHERE OLD.status IS NOT NEW.status
      UNION ALL SELECT 'priority' AS k, NEW.priority AS v WHERE OLD.priority IS NOT NEW.priority
      UNION ALL SELECT 'due_date' AS k, NEW.due_date AS v WHERE OLD.due_date IS NOT NEW.due_date
      UNION ALL SELECT 'start_at' AS k, NEW.start_at AS v WHERE OLD.start_at IS NOT NEW.start_at
      UNION ALL SELECT 'end_at' AS k, NEW.end_at AS v WHERE OLD.end_at IS NOT NEW.end_at
      UNION ALL SELECT 'rrule' AS k, NEW.rrule AS v WHERE OLD.rrule IS NOT NEW.rrule
      UNION ALL SELECT 'exdates' AS k, NEW.exdates AS v WHERE OLD.exdates IS NOT NEW.exdates
      UNION ALL SELECT '_add_exdates' AS k, (SELECT json_group_array(value) FROM json_each((CASE WHEN json_valid(NEW.exdates) THEN NEW.exdates ELSE '[]' END)) WHERE value NOT IN (SELECT value FROM json_each((CASE WHEN json_valid(OLD.exdates) THEN OLD.exdates ELSE '[]' END)))) AS v WHERE OLD.exdates IS NOT NEW.exdates
      UNION ALL SELECT '_del_exdates' AS k, (SELECT json_group_array(value) FROM json_each((CASE WHEN json_valid(OLD.exdates) THEN OLD.exdates ELSE '[]' END)) WHERE value NOT IN (SELECT value FROM json_each((CASE WHEN json_valid(NEW.exdates) THEN NEW.exdates ELSE '[]' END)))) AS v WHERE OLD.exdates IS NOT NEW.exdates
      UNION ALL SELECT 'recurrence_parent_id' AS k, NEW.recurrence_parent_id AS v WHERE OLD.recurrence_parent_id IS NOT NEW.recurrence_parent_id
      UNION ALL SELECT 'tags' AS k, NEW.tags AS v WHERE OLD.tags IS NOT NEW.tags
      UNION ALL SELECT '_add_tags' AS k, (SELECT json_group_array(value) FROM json_each((CASE WHEN json_valid(NEW.tags) THEN NEW.tags ELSE '[]' END)) WHERE value NOT IN (SELECT value FROM json_each((CASE WHEN json_valid(OLD.tags) THEN OLD.tags ELSE '[]' END)))) AS v WHERE OLD.tags IS NOT NEW.tags
      UNION ALL SELECT '_del_tags' AS k, (SELECT json_group_array(value) FROM json_each((CASE WHEN json_valid(OLD.tags) THEN OLD.tags ELSE '[]' END)) WHERE value NOT IN (SELECT value FROM json_each((CASE WHEN json_valid(NEW.tags) THEN NEW.tags ELSE '[]' END)))) AS v WHERE OLD.tags IS NOT NEW.tags
      UNION ALL SELECT 'checklist' AS k, NEW.checklist AS v WHERE OLD.checklist IS NOT NEW.checklist
      UNION ALL SELECT 'reminders' AS k, NEW.reminders AS v WHERE OLD.reminders IS NOT NEW.reminders
      UNION ALL SELECT 'sort_order' AS k, NEW.sort_order AS v WHERE OLD.sort_order IS NOT NEW.sort_order
      UNION ALL SELECT 'pinned' AS k, NEW.pinned AS v WHERE OLD.pinned IS NOT NEW.pinned
      UNION ALL SELECT 'created_at' AS k, NEW.created_at AS v WHERE OLD.created_at IS NOT NEW.created_at
      UNION ALL SELECT 'updated_at' AS k, NEW.updated_at AS v WHERE OLD.updated_at IS NOT NEW.updated_at
      UNION ALL SELECT 'completed_at' AS k, NEW.completed_at AS v WHERE OLD.completed_at IS NOT NEW.completed_at
      UNION ALL SELECT 'deleted_at' AS k, NEW.deleted_at AS v WHERE OLD.deleted_at IS NOT NEW.deleted_at
      UNION ALL SELECT 'deadline' AS k, NEW.deadline AS v WHERE OLD.deadline IS NOT NEW.deadline
      UNION ALL SELECT 'duration_min' AS k, NEW.duration_min AS v WHERE OLD.duration_min IS NOT NEW.duration_min
      UNION ALL SELECT 'someday' AS k, NEW.someday AS v WHERE OLD.someday IS NOT NEW.someday
      UNION ALL SELECT 'waiting' AS k, NEW.waiting AS v WHERE OLD.waiting IS NOT NEW.waiting
      UNION ALL SELECT 'rrule_tz' AS k, NEW.rrule_tz AS v WHERE OLD.rrule_tz IS NOT NEW.rrule_tz
      UNION ALL SELECT 'assignee_id' AS k, NEW.assignee_id AS v WHERE OLD.assignee_id IS NOT NEW.assignee_id
      UNION ALL SELECT 'actual_min' AS k, NEW.actual_min AS v WHERE OLD.actual_min IS NOT NEW.actual_min)) WHERE f <> '{}';
END;

CREATE TRIGGER sync_del_tasks AFTER DELETE ON tasks WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('tasks', OLD.id, json_object('deleted_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '_purged', 1), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

DROP TRIGGER sync_ins_focus_sessions;
DROP TRIGGER sync_upd_focus_sessions;
DROP TRIGGER sync_del_focus_sessions;

CREATE TRIGGER sync_ins_focus_sessions AFTER INSERT ON focus_sessions WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('focus_sessions', NEW.id, json_object('id', NEW.id, 'task_id', NEW.task_id, 'mode', NEW.mode, 'start_at', NEW.start_at, 'end_at', NEW.end_at, 'seconds', NEW.seconds, 'confirmed', NEW.confirmed, 'deleted_at', NULL), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

CREATE TRIGGER sync_upd_focus_sessions AFTER UPDATE ON focus_sessions WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at)
  SELECT 'focus_sessions', NEW.id, f, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM (SELECT json_group_object(k, v) AS f FROM (
      SELECT 'id' AS k, NEW.id AS v WHERE OLD.id IS NOT NEW.id
      UNION ALL SELECT 'task_id' AS k, NEW.task_id AS v WHERE OLD.task_id IS NOT NEW.task_id
      UNION ALL SELECT 'mode' AS k, NEW.mode AS v WHERE OLD.mode IS NOT NEW.mode
      UNION ALL SELECT 'start_at' AS k, NEW.start_at AS v WHERE OLD.start_at IS NOT NEW.start_at
      UNION ALL SELECT 'end_at' AS k, NEW.end_at AS v WHERE OLD.end_at IS NOT NEW.end_at
      UNION ALL SELECT 'seconds' AS k, NEW.seconds AS v WHERE OLD.seconds IS NOT NEW.seconds
      UNION ALL SELECT 'confirmed' AS k, NEW.confirmed AS v WHERE OLD.confirmed IS NOT NEW.confirmed)) WHERE f <> '{}';
END;

CREATE TRIGGER sync_del_focus_sessions AFTER DELETE ON focus_sessions WHEN (SELECT value FROM sync_state WHERE key = 'record') = '1' BEGIN
  INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('focus_sessions', OLD.id, json_object('deleted_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
