/**
 * The only code that talks to PostHog (PLAN D400). Nothing is sent until the user says yes, in dev
 * builds or without a key; a blocked or offline request is dropped quietly.
 */
import { markDone, type DoneEvent } from "../domain/features";
import { eventProps, viewKind, type Analytics, type AnalyticsEvent, type FeatureUsed, type PLATFORMS } from "../domain/analytics";
import type { ViewId } from "../domain/types";
import { useSettings } from "./settings";
import { toast } from "./toast";

export const ANALYTICS_HOST = "https://eu.i.posthog.com";
let apiKey: string | null = null;
/** Each app plugs in its public project key at boot, release builds only, and counts the launch. */
export function configureAnalytics(key: string | undefined, platform: (typeof PLATFORMS)[number]) {
  apiKey = key || null;
  // Settings hydrate after boot, and consent can come later: count the launch once it's allowed.
  const opened = () => daily({ name: "app_opened", platform });
  opened();
  useSettings.subscribe(opened);
}

const set = (patch: Partial<Analytics>) => {
  const { settings, update } = useSettings.getState();
  update({ analytics: { ...settings.analytics, ...patch } });
};

function send(e: AnalyticsEvent) {
  const { consent, id } = useSettings.getState().settings.analytics;
  const properties = eventProps(e);
  if (!apiKey || consent !== "granted" || !id || !properties) return;
  void fetch(`${ANALYTICS_HOST}/i/v0/e/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: apiKey, event: e.name, distinct_id: id, properties: { ...properties, $lib: "momentum" }, timestamp: new Date().toISOString() }),
  }).catch(() => {});
}

// ponytail: kept in memory, so a restart can send the same usage event again that day; fine for daily counts.
const sentToday = new Set<string>();
/** Usage events go at most once per value per local day. */
function daily(e: Extract<AnalyticsEvent, { name: "app_opened" | "view_opened" | "feature_used" }>) {
  if (useSettings.getState().settings.analytics.consent !== "granted") return;
  const key = `${new Date().toDateString()}|${JSON.stringify(e)}`;
  if (sentToday.has(key)) return;
  sentToday.add(key);
  send(e);
}
export const trackView = (v: ViewId) => ((view) => view && daily({ name: "view_opened", view }))(viewKind(v));
export const trackFeature = (feature: FeatureUsed) => daily({ name: "feature_used", feature });

/** Counts a first-time event once per account (`seen` syncs with settings). The first task also asks for consent, once. */
export function trackFirst(e: Extract<AnalyticsEvent, { name: "task_first_added" | "calendar_first_connected" | "day_first_scheduled" }>) {
  const a = useSettings.getState().settings.analytics;
  if (a.seen.includes(e.name)) return;
  set({ seen: [...a.seen, e.name] });
  send(e);
  if (e.name === "task_first_added" && a.consent === "unset" && apiKey) {
    // Asked once; letting it go counts as No (spec story 18). Settings → Help & about changes it.
    set({ consent: "declined" });
    toast("Share anonymous usage counts? Only which first steps you reach, never your tasks.", { label: "Share", run: () => (setConsent(true), send(e)) }, 15000);
  }
}

export function setConsent(on: boolean) {
  if (!on) return set({ consent: "declined", id: null });
  set({ consent: "granted", id: crypto.randomUUID() });
  send({ name: "consent_granted" });
}

/** Ticks the Getting started item for `event` (written only the first time, D168) and counts the use. */
export function trackDone(event: DoneEvent) {
  const { settings, update } = useSettings.getState();
  const next = markDone(settings.gettingStarted, event);
  if (next !== settings.gettingStarted) update({ gettingStarted: next });
  trackFeature(event);
}
