/*
 * The shared domain code the inbound function runs (ADR 0008): the same quick-add parser and permission rules as the apps.
 * The tools themselves run from `_shared/agentTools.ts` (its own bundle is mcp's). `node scripts/bundle-inbound.mjs` bundles
 * this file into core.bundle.js for Deno; a test fails if the bundle is stale or pulls in anything impure.
 */
export { parseQuickAdd } from "../../../src/domain/quickAdd";
export { bestName } from "../../../src/domain/fuzzy";
export { durationMinutes, hhmm, toLocalDate } from "../../../src/domain/dates";
export { CHAT_COMMAND_SCOPE, TOOL_OP, decide, denyMessage, grantScopes, missingScope } from "../../../src/domain/agentPermissions";
export { toolsFor } from "../../../src/domain/agentTools";
export type { AgentGrant, AgentScope } from "../../../src/domain/agentPermissions";
export { addDaysLocal, todayLocal } from "../../../src/domain/dates";
export type { Schedule } from "../../../src/domain/types";
