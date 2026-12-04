import { describe, expect, it } from "vitest";
import { peerColor, peersByTask, peersFrom } from "./presence";

describe("list presence", () => {
  it("drops me and malformed entries, keeps the latest task per person", () => {
    const peers = peersFrom({ me: [{ taskId: "a" }], bo: [{ taskId: "a" }, { taskId: "b" }], cy: [{}], dee: [], eve: [null] }, "me");
    expect(peers).toEqual({ bo: "b", cy: null, eve: null });
  });

  it("groups people by the task they have open", () => {
    expect(peersByTask({ zed: "t1", amy: "t1", bob: null, cat: "t2" })).toEqual({ t1: ["amy", "zed"], t2: ["cat"] });
  });

  it("gives an account the same colour every time", () => {
    expect(peerColor("abc")).toBe(peerColor("abc"));
    expect(peerColor("abc")).toMatch(/^var\(--l-[a-z]+\)$/);
  });
});
