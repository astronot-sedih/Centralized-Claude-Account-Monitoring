import { describe, it, expect } from "vitest";
import { rowCells, emptyMessage } from "@/components/monitoring/usageTreeView.js";

describe("usage tree rendering", () => {
  it("shows 'tak terukur' instead of 0 for a workspace with no traffic", () => {
    const cells = rowCells({ requests: 0, units: null, costUsd: null, measurable: false });
    expect(cells.units).toBe("tak terukur");
    expect(cells.cost).toBe("tak terukur");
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
});
