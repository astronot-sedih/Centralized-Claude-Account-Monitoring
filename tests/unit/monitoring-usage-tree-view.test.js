import { describe, it, expect } from "vitest";
import { rowCells, emptyMessage, totalRow } from "@/components/monitoring/usageTreeView.js";

describe("usage tree rendering", () => {
  it("shows 'tak terukur' instead of 0 for a workspace with no traffic", () => {
    const cells = rowCells({ requests: 0, units: null, costUsd: null, measurable: false });
    expect(cells.units).toBe("tak terukur");
    expect(cells.cost).toBe("tak terukur");
    expect(cells.requests).toBe("tak terukur");
    expect(cells.units).not.toBe("0");
  });

  it("formats measurable rows as numbers", () => {
    const cells = rowCells({ requests: 3, units: 12400000, costUsd: 132.53, measurable: true });
    expect(cells.requests).toBe("3");
    expect(cells.cost).toMatch(/132/);
  });

  it("explains an entirely empty tree instead of showing a bare table", () => {
    expect(emptyMessage({ workspaces: [], totals: { requests: 0 } }))
      .toMatch(/belum ada traffic|lewat Dakara Router/i);
  });

  it("keys the empty message on requests, not on the workspace list", () => {
    const tree = { workspaces: [{ id: "Tim A", name: "Tim A" }], totals: { requests: 0 } };
    expect(emptyMessage(tree)).toMatch(/belum ada traffic/i);
  });

  it("shows no empty message once there is traffic", () => {
    expect(emptyMessage({ workspaces: [], totals: { requests: 1 } })).toBeNull();
  });

  it("never renders 0 in the TOTAL row when nothing was measured", () => {
    const cells = rowCells(totalRow({ totals: { requests: 0, units: 0, costUsd: 0 } }));
    expect(cells).toEqual({ requests: "tak terukur", units: "tak terukur", cost: "tak terukur" });
  });

  it("formats the TOTAL row once there is traffic", () => {
    const cells = rowCells(totalRow({ totals: { requests: 2, units: 10, costUsd: 1.5 } }));
    expect(cells).toEqual({ requests: "2", units: "10", cost: "$1.50" });
  });
});
