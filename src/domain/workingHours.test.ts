import { describe, expect, it } from "vitest";
import { calendarChoices } from "./calendarChoices";
import { formatRanges, parseRanges } from "./workingHours";
import type { CalendarEvent } from "./types";

describe("working hours text", () => {
  it("round-trips ranges and reads a blank day as a day off", () => {
    const r = [{ start: "09:00", end: "12:00" }, { start: "22:00", end: "02:00" }];
    expect(parseRanges(formatRanges(r))).toEqual(r);
    expect(parseRanges("")).toEqual([]);
    expect(parseRanges("9:00 - 17:30")).toEqual([{ start: "09:00", end: "17:30" }]);
  });
  it("rejects anything malformed", () => {
    expect(parseRanges("9-17")).toBeNull();
    expect(parseRanges("09:00-09:00")).toBeNull();
    expect(parseRanges("09:00-25:00")).toBeNull();
  });
});

describe("calendarChoices", () => {
  const ev = (p: Partial<CalendarEvent>) => ({ subscriptionId: null, deletedAt: null, ...p }) as CalendarEvent;
  it("lists own, subscribed and connected calendars with their default", () => {
    const got = calendarChoices(
      [ev({ link: { provider: "google", calendarId: "x@y", externalId: null, etag: null, syncedAt: null } })],
      [{ id: "s1", name: "Work" }],
      [{ provider: "google", calendars: [{ id: "b#contacts@group.v.calendar.google.com", name: "Birthdays" }] }],
    );
    expect(got.map((c) => [c.id, c.name, c.fallback])).toEqual([
      ["local", "Momentum", "busy"],
      ["sub:s1", "Work", "busy"],
      ["google:b#contacts@group.v.calendar.google.com", "Birthdays", "free"],
      ["google:x@y", "Google Calendar", "busy"],
    ]);
  });
});
