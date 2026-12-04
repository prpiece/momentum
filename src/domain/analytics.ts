/**
 * Opt-in activation counts (PLAN D400, spec docs/specs/2026-11-27-roadmap/onboarding-posthog.md).
 * The events are a closed union: values are enums or counts, so a title or note cannot be sent.
 */

import { DONE_EVENTS } from "./features";
import { MODULE_VIEWS, SMART_LISTS, type ViewId } from "./types";

export const CONSENTS = ["unset", "granted", "declined"] as const;
export const CALENDAR_PROVIDERS = ["google", "outlook", "subscription"] as const;
export const PLATFORMS = ["windows", "macos", "linux", "android", "ios"] as const;
/** Screens by kind: a list, tag or saved filter is never sent by name or id. */
export const VIEW_KINDS = [...SMART_LISTS, ...MODULE_VIEWS, "list", "tag", "filter"] as const;
export const FEATURES_USED = [...DONE_EVENTS, "plan:day"] as const;
export type FeatureUsed = (typeof FEATURES_USED)[number];

export const viewKind = (v: ViewId) => VIEW_KINDS.find((k) => k === v.split(":")[0]) ?? null;

export type AnalyticsEvent =
  | { name: "task_first_added" }
  | { name: "calendar_first_connected"; provider: (typeof CALENDAR_PROVIDERS)[number] }
  | { name: "day_first_scheduled"; tasks_placed: number }
  | { name: "consent_granted" }
  | { name: "app_opened"; platform: (typeof PLATFORMS)[number] }
  | { name: "view_opened"; view: (typeof VIEW_KINDS)[number] }
  | { name: "feature_used"; feature: FeatureUsed };
export type AnalyticsEventName = AnalyticsEvent["name"];

/** "unset" means never asked. `id` is random, made on opt-in and cleared on opt-out. `seen` lists the first-time events already reached, sent or not. */
export type Analytics = { consent: (typeof CONSENTS)[number]; id: string | null; seen: AnalyticsEventName[] };

/** Shown in Settings, so the user can check what can leave the device. */
export const ANALYTICS_EVENT_LABELS: Record<AnalyticsEventName, string> = {
  task_first_added: "You added your first task",
  calendar_first_connected: "You connected your first calendar (which kind only)",
  day_first_scheduled: "You planned your first day (how many tasks)",
  consent_granted: "You turned this on",
  app_opened: "You opened the app (once a day; which system)",
  view_opened: "Which screens you open (once a day each; lists, tags and filters only as \"a list\", never by name)",
  feature_used: "Which features you use (once a day each, such as quick add, Matrix, habits, focus, Plan my day)",
};
const NAMES = Object.keys(ANALYTICS_EVENT_LABELS) as AnalyticsEventName[];

export const ANALYTICS_DEFAULTS: Analytics = { consent: "unset", id: null, seen: [] };

export function parseAnalytics(raw: unknown): Analytics {
  if (typeof raw !== "object" || raw === null) return ANALYTICS_DEFAULTS;
  const r = raw as Record<string, unknown>;
  const consent = CONSENTS.find((c) => c === r.consent) ?? "unset";
  return {
    consent,
    id: consent === "granted" && typeof r.id === "string" && /^[\w-]{8,64}$/.test(r.id) ? r.id : null,
    seen: ((s) => (Array.isArray(s) ? NAMES.filter((n) => s.includes(n)) : []))(r.seen),
  };
}

/** The properties PostHog receives for `e`, rebuilt key by key so nothing else rides along; null drops the event. */
export function eventProps(e: AnalyticsEvent): Record<string, string | number> | null {
  switch (e.name) {
    case "calendar_first_connected":
      return CALENDAR_PROVIDERS.includes(e.provider) ? { provider: e.provider } : null;
    case "day_first_scheduled":
      return Number.isInteger(e.tasks_placed) && e.tasks_placed >= 0 ? { tasks_placed: Math.min(e.tasks_placed, 999) } : null;
    case "app_opened":
      return PLATFORMS.includes(e.platform) ? { platform: e.platform } : null;
    case "view_opened":
      return VIEW_KINDS.includes(e.view) ? { view: e.view } : null;
    case "feature_used":
      return FEATURES_USED.includes(e.feature) ? { feature: e.feature } : null;
    case "task_first_added":
    case "consent_granted":
      return NAMES.includes(e.name) ? {} : null;
    default:
      return null;
  }
}
