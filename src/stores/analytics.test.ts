import { beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../domain/settings";
import { eventProps, parseAnalytics, type AnalyticsEvent } from "../domain/analytics";

vi.mock("../db/settings", () => ({ loadSettings: async () => DEFAULT_SETTINGS, saveSettings: async () => undefined }));
const fetchMock = vi.fn(async () => new Response());
vi.stubGlobal("fetch", fetchMock);

const { useSettings } = await import("./settings");
const { configureAnalytics, setConsent, trackFirst } = await import("./analytics");
const { setToast } = await import("./toast");
const sent = () => fetchMock.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));

beforeEach(() => {
  fetchMock.mockClear();
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  configureAnalytics("phc_test", "windows");
});

it("sends nothing before consent, and asks once on the first task; ignoring the ask is No", () => {
  const asks: string[] = [];
  setToast((m) => asks.push(m));
  trackFirst({ name: "task_first_added" });
  trackFirst({ name: "calendar_first_connected", provider: "google" });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(asks).toHaveLength(1);
  expect(useSettings.getState().settings.analytics.consent).toBe("declined");
});

it("accepting the ask sends consent and the first task, then each first event once, with only allowed keys", () => {
  let accept = () => {};
  setToast((_m, action) => (accept = action!.run));
  trackFirst({ name: "task_first_added" });
  accept();
  trackFirst({ name: "day_first_scheduled", tasks_placed: 4 });
  trackFirst({ name: "day_first_scheduled", tasks_placed: 9 });
  const all = sent();
  expect(all.filter((b) => b.event === "app_opened").map((b) => b.properties)).toEqual([{ platform: "windows", $lib: "momentum" }]); // the launch, once consent arrives
  const body = all.filter((b) => b.event !== "app_opened");
  expect(body.map((b) => b.event)).toEqual(["consent_granted", "task_first_added", "day_first_scheduled"]);
  expect(body[2].properties).toEqual({ tasks_placed: 4, $lib: "momentum" });
  expect(new Set(body.map((b) => b.distinct_id)).size).toBe(1);
});

it("opting out stops sending and drops the id; no key or dev build sends nothing", () => {
  setConsent(true);
  setConsent(false);
  expect(useSettings.getState().settings.analytics).toMatchObject({ consent: "declined", id: null });
  trackFirst({ name: "task_first_added" });
  configureAnalytics(undefined, "windows");
  setConsent(true);
  trackFirst({ name: "day_first_scheduled", tasks_placed: 1 });
  expect(sent().map((b) => b.event).filter((e) => e !== "app_opened")).toEqual(["consent_granted"]);
});

it("a stray string never reaches PostHog, and a sender failure never throws", async () => {
  const titled = { name: "calendar_first_connected", provider: "My secret calendar", title: "Essay" } as unknown as AnalyticsEvent;
  expect(eventProps(titled)).toBeNull();
  expect(eventProps({ name: "task_first_added", title: "Essay" } as unknown as AnalyticsEvent)).toEqual({});
  expect(parseAnalytics({ consent: "granted", id: "x".repeat(10), seen: ["task_first_added", "Essay"] }).seen).toEqual(["task_first_added"]);
  fetchMock.mockRejectedValueOnce(new Error("blocked"));
  setConsent(true);
  await Promise.resolve();
});

it("usage events go once a day per value, lists only by kind, and only with consent", async () => {
  const { trackView, trackFeature } = await import("./analytics");
  trackView("list:abc-123");
  expect(fetchMock).not.toHaveBeenCalled();
  setConsent(true);
  trackView("list:abc-123");
  trackView("list:other");
  trackView("today");
  trackFeature("plan:day");
  trackFeature("plan:day");
  const body = sent().filter((b) => b.event !== "app_opened");
  expect(body.map((b) => [b.event, b.properties.view ?? b.properties.feature ?? null])).toEqual([
    ["consent_granted", null], ["view_opened", "list"], ["view_opened", "today"], ["feature_used", "plan:day"],
  ]);
  expect(JSON.stringify(body)).not.toContain("abc-123");
});
