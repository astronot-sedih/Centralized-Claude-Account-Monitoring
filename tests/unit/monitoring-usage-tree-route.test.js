import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const state = vi.hoisted(() => ({ rows: [], profiles: [], map: {}, conns: [], filters: [], fail: false }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({
  getUsageHistory: async (filter) => {
    state.filters.push(filter);
    if (state.fail) throw new Error("db down");
    return state.rows;
  },
}));
vi.mock("@/lib/db/repos/profilesRepo.js", () => ({
  listProfiles: async () => state.profiles,
  getConnectionProfileMap: async () => state.map,
}));
vi.mock("@/lib/localDb", () => ({ getProviderConnections: async () => state.conns }));

const { GET } = await import("@/app/api/monitoring/usage-tree/route.js");
const call = (q = "") => GET(new Request(`http://localhost/api/monitoring/usage-tree${q}`));
const row = (timestamp, connectionId = "c1") => ({
  timestamp, connectionId, cost: 1, tokens: { prompt_tokens: 10, completion_tokens: 5 },
});

describe("GET /api/monitoring/usage-tree", () => {
  beforeEach(() => {
    Object.assign(state, { rows: [], profiles: [], map: {}, conns: [], filters: [], fail: false });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it("rejects a period that is not one of ACTIVITY_PERIODS", async () => {
    const res = await call("?period=' OR 1=1--");
    expect(res.status).toBe(400);
  });

  it("defaults to 7d when no period is given", async () => {
    const data = await (await call()).json();
    expect(data.period).toBe("7d");
    expect(data.days).toBe(7);
  });

  it("returns an empty tree with no rows rather than throwing", async () => {
    const data = await (await call("?period=day")).json();
    expect(data.workspaces).toEqual([]);
    expect(data.totals.requests).toBe(0);
  });

  it("never queries usage for a rejected period", async () => {
    await call("?period=all");
    await call("?period=");
    expect(state.filters).toEqual([]);
  });

  it("widens the query by a day and then keeps only rows on local dates in range", async () => {
    vi.stubEnv("MONITOR_TZ", "Asia/Jakarta");
    vi.useFakeTimers({ now: new Date("2026-03-10T05:00:00Z") });
    state.conns = [{ id: "c1", provider: "claude", name: "Ani" }];
    state.rows = [
      row("2026-03-09T16:59:59.000Z"), // 9 Mar 23:59 local: out
      row("2026-03-09T17:00:00.000Z"), // 10 Mar 00:00 local: in
      row("2026-03-10T16:59:59.000Z"), // 10 Mar 23:59 local: in
      row("2026-03-10T17:00:00.000Z"), // 11 Mar 00:00 local: out
    ];
    const res = await call("?period=day");
    const data = await res.json();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(data).toMatchObject({ startDate: "2026-03-10", endDate: "2026-03-10", days: 1 });
    expect(data.totals).toMatchObject({ requests: 2, costUsd: 2 });
    expect(state.filters).toEqual([{
      provider: "claude",
      startDate: "2026-03-09T00:00:00.000Z",
      endDate: "2026-03-11T23:59:59.999Z",
    }]);
  });

  it("lists only Claude connections, ignoring other providers and stale assignments", async () => {
    state.conns = [
      { id: "c1", provider: "claude", name: "Ani" },
      { id: "c2", provider: "claude", email: "budi@example.test" },
      { id: "x1", provider: "openai", name: "Other" },
    ];
    state.profiles = [{ id: "p1", name: "Team A" }];
    state.map = { c1: "p1", x1: "p1", deleted: "p1" };
    const data = await (await call()).json();
    const tree = data.workspaces.map((w) => [w.name, w.accounts.map((a) => a.account)]);
    expect(tree).toEqual([
      ["Team A", ["Ani"]],
      ["Tanpa workspace", ["budi@example.test"]],
    ]);
    expect(data.unmeasurableAccounts).toBe(2);
  });

  it("skips rows that carry no connectionId", async () => {
    state.rows = [row(new Date().toISOString(), null)];
    const data = await (await call()).json();
    expect(data.workspaces).toEqual([]);
  });

  it("answers 500 with the error when a lookup fails", async () => {
    state.fail = true;
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "db down" });
  });
});
