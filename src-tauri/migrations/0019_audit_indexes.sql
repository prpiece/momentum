-- Missing foreign-key and hot-query indexes identified in the v1.7.0 audit.
-- Index-only migration: no synced table columns change, so sync triggers stay valid.

CREATE INDEX IF NOT EXISTS idx_tasks_list_id ON tasks(list_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent_id ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_section_id ON tasks(section_id);
CREATE INDEX IF NOT EXISTS idx_tasks_recurrence_parent_id ON tasks(recurrence_parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_generated_from ON tasks(generated_from);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_task_id ON focus_sessions(task_id);
CREATE INDEX IF NOT EXISTS idx_sections_list_id ON sections(list_id);
CREATE INDEX IF NOT EXISTS idx_lists_folder_id ON lists(folder_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_calendar_events_recurrence_parent_id ON calendar_events(recurrence_parent_id);
CREATE INDEX IF NOT EXISTS idx_calendar_events_subscription_id ON calendar_events(subscription_id);
CREATE INDEX IF NOT EXISTS idx_habits_group_id ON habits(group_id);
CREATE INDEX IF NOT EXISTS idx_plan_blocks_revision ON plan_blocks(revision);
CREATE INDEX IF NOT EXISTS idx_task_activity_batch_id ON task_activity(batch_id);
