import { describe, expect, it } from "vitest";
import { summaryTiles, formatUnits, formatUsd, pageFootnote } from "../../src/lib/monitoring/view.js";
import { FOOTNOTES } from "../../src/lib/monitoring/report/buildReport.js";

describe("summaryTiles", () => {
  const report = {
    summary: { atRiskCount: 2, measuredCount: 2, unmeasuredCount: 9, limitDaysThisWeek: 3, failedReadCount: 1, accountCount: 11 },
    coverage: { samplesTaken: 9, samplesExpected: 24, percent: 37.5, partial: true },
  };

  it("colours the at-risk tile by what the number means, not a fixed status", () => {
    // StatCard `tone` semantics from the design system.
    const tiles = summaryTiles(report);
    const risk = tiles.find((t) => t.key === "atRisk");
    expect(risk.value).toBe(2);
    expect(risk.tone).toBe("critical");
    expect(summaryTiles({ ...report, summary: { ...report.summary, atRiskCount: 0 } })
      .find((t) => t.key === "atRisk").tone).toBe("low");
  });

  it("always surfaces how many accounts cannot be measured", () => {
    const tile = summaryTiles(report).find((t) => t.key === "unmeasured");
    expect(tile.value).toBe(9);
    expect(tile.hint).toMatch(/kuota/i);
  });

  it("flags a failed read rather than hiding it", () => {
    expect(summaryTiles(report).find((t) => t.key === "failed").tone).toBe("high");
    expect(summaryTiles({ ...report, summary: { ...report.summary, failedReadCount: 0 } })
      .find((t) => t.key === "failed")).toBeUndefined();
  });
});

describe("formatters", () => {
  it("formats units with Indonesian grouping and no decimals", () => {
    expect(formatUnits(34833941)).toBe("34.833.941");
    expect(formatUnits(null)).toBe("tak terukur");
  });

  it("formats small costs without rounding them to zero", () => {
    expect(formatUsd(135.03)).toBe("$135.03");
    expect(formatUsd(0.0004)).toBe("$0.0004");
    expect(formatUsd(null)).toBe("tak terukur");
  });
});

describe("pageFootnote", () => {
  it("still matches the wording of the shared FOOTNOTES", () => {
    // A silent no-op would leave the page pointing at a quota column it lacks.
    const out = FOOTNOTES.map(pageFootnote);
    expect(out.filter((text, i) => text !== FOOTNOTES[i])).toHaveLength(1);
    expect(out.join(" ")).not.toContain("kolom kuota");
    expect(out.join(" ")).toContain("/dashboard/quota");
  });
});
