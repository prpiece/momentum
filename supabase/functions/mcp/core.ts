/*
 * The shared domain code the hosted MCP server runs (ADR 0009, as ADR 0008 does for chats): the agent request
 * parser, quick-add parser, row mapping, views, permissions and the tool list. `node scripts/bundle-inbound.mjs`
 * bundles this file into core.bundle.js for Deno; mcp.test.ts checks the bundle is current and pure.
 */
export { AgentError, agentEvent, agentTask, applyPlanned, checkHabit, eventPatch, parseRequest, reasonOf, resolveOne } from "../../../src/domain/agentOps";
export type { AgentRequest, AgentTask, ManageRequest, TaskPatch } from "../../../src/domain/agentOps";
export { decide, denyMessage, gate, normaliseScopes, TOOL_OP, toolOps } from "../../../src/domain/agentPermissions";
export { askMessage, requestKey } from "../../../src/domain/agentApprovals";
export type { AgentGrant, AgentScope, Impact } from "../../../src/domain/agentPermissions";
export { AGENT_INSTRUCTIONS, DATA_NOTICE, taskIdsIn, toolsFor, withOrigins } from "../../../src/domain/agentTools";
export { originLabel } from "../../../src/domain/changeHistory";
export type { ChangeSource } from "../../../src/domain/changeHistory";
export { parseQuickAdd } from "../../../src/domain/quickAdd";
export { nameKey } from "../../../src/domain/fuzzy";
export { eventToRow, folderToRow, listToRow, parseActivity, parseEvent, parseFolder, parseList, parsePlanBlock, parseTag, parseTask, taskToRow } from "../../../src/db/rows";
export { habitToRow, parseCheckin, parseHabit } from "../../../src/db/habitRows";
export { derive, inSmartList, matchScore, sortVMs } from "../../../src/domain/taskViews";
export { EVERYTHING } from "../../../src/domain/assignee";
export type { TaskVM } from "../../../src/domain/taskViews";
export { matchesFilter, parseFilter } from "../../../src/domain/filter";
export { addDaysLocal, atLocalTime, daysBetween, durationMinutes, hhmm, scheduleDate, setDayEndHour, timed, todayLocal, toLocalDate } from "../../../src/domain/dates";
export { detachOccurrence, effective, nextOccurrence, shiftSeries, splitSeries } from "../../../src/domain/recurrence";
export { calendarItems } from "../../../src/domain/calendar";
export { currentBlocks } from "../../../src/domain/autoPlan";
export { currentStreak, goalLabel, isBuild, isDone, isDueToday, isWeeklyTotal, periodValue, targetOf } from "../../../src/domain/habits";
export type { Habit } from "../../../src/domain/habits";
export { canAddChild } from "../../../src/domain/folders";
export { attachmentRefs, isAttachmentName } from "../../../src/domain/attachments";
export { parseSettings } from "../../../src/domain/settings";
export { INBOX_ID, MAX_SUBTASK_DEPTH, SMART_LISTS } from "../../../src/domain/types";
export type { CalendarEvent, LocalDate, Schedule, SmartListId, Tag, Task, TaskList } from "../../../src/domain/types";
