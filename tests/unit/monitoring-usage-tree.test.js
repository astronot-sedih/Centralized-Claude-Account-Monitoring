import { describe, it, expect } from "vitest";
import { buildUsageTree } from "@/lib/monitoring/usageTree.js";
import { UNASSIGNED } from "@/lib/monitoring/profileFilter.js";

const row = (connectionId, over = {}) => ({
  connectionId, provider: "claude", model: "claude-sonnet-5-5", cost: 1.5,
  tokens: { promptTokens: 1000, completionTokens: 200 }, ...over,
});

describe("buildUsageTree", () => {
  it("groups accounts under their workspace and sums children into the parent", () => {
    const t = buildUsageTree({
      rows: [row("c1"), row("c1"), row("c2")],
      profileNames: { c1: "Rafli", c2: "Rafli" },
      connectionNames: { c1: "joko", c2: "budi" },
    });
    expect(t.workspaces).toHaveLength(1);
    expect(t.workspaces[0].name).toBe("Rafli");
    expect(t.workspaces[0].requests).toBe(3);
    expect(t.workspaces[0].accounts.map((a) => a.account)).toEqual(["joko", "budi"]);
    expect(t.workspaces[0].costUsd).toBeCloseTo(4.5);
    expect(t.totals.requests).toBe(3);
  });

  it("reads token counts nested inside row.tokens, not the top level", () => {
    const t = buildUsageTree({ rows: [row("c1")], profileNames: {}, connectionNames: {} });
    // promptTokens 1000 x1 + completionTokens 200 x5 = 2000
    expect(t.totals.units).toBe(2000);
  });

  it("puts a row whose connection no longer exists under the unassigned workspace", () => {
    const t = buildUsageTree({ rows: [row("ghost")], profileNames: {}, connectionNames: {} });
    expect(t.workspaces[0].id).toBe(UNASSIGNED);
    expect(t.workspaces[0].accounts[0].connectionId).toBe("ghost");
  });

  it("keeps a workspace with accounts but no traffic, marked unmeasurable", () => {
    const t = buildUsageTree({
      rows: [], profileNames: { c9: "Ops" }, connectionNames: { c9: "siti" },
    });
    const ops = t.workspaces.find((w) => w.name === "Ops");
    expect(ops.measurable).toBe(false);
    expect(ops.units).toBeNull();
    expect(ops.costUsd).toBeNull();
    expect(t.unmeasurableAccounts).toBe(1);
  });

  it("keeps a measured account's numbers while its unmeasured sibling stays null", () => {
    const t = buildUsageTree({
      rows: [row("c1")],
      profileNames: { c1: "Mix", c2: "Mix" },
      connectionNames: { c1: "a", c2: "b" },
    });
    const ws = t.workspaces[0];
    expect(ws.measurable).toBe(true);
    expect(ws.units).toBe(2000);
    expect(ws.costUsd).toBeCloseTo(1.5);
    const b = ws.accounts.find((a) => a.account === "b");
    expect(b.measurable).toBe(false);
    expect(b.units).toBeNull();
    expect(b.costUsd).toBeNull();
  });

  it("sorts workspaces by cost descending, unmeasurable last", () => {
    const t = buildUsageTree({
      rows: [row("c1", { cost: 1 }), row("c2", { cost: 9 })],
      profileNames: { c1: "A", c2: "B", c3: "Z" },
      connectionNames: { c1: "a", c2: "b", c3: "z" },
    });
    expect(t.workspaces.map((w) => w.name)).toEqual(["B", "A", "Z"]);
  });
});
