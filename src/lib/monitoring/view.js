// View-model logic for the monitoring dashboard page.
//
// Separated from the JSX so it can be unit-tested: this repo's vitest runs in
// a node environment with no JSX transform, and the decisions worth testing
// (which label an empty cell gets, which tone a tile takes) are decisions, not
// markup.

export const UNMEASURABLE = "tak terukur";

// The shared footnotes point at the quota columns, which the daily email still
// has but the dashboard page does not. Redirect the pointer for the page only;
// do not "tidy" this away or edit FOOTNOTES, or one of the two surfaces becomes
// wrong.
export const pageFootnote = (text) =>
  text.replace(
    "Lihat kolom kuota untuk pemakaian sebenarnya.",
    "Lihat halaman Kuota (/dashboard/quota) untuk pemakaian sebenarnya.",
  );

const nf = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

export function formatUnits(units) {
  if (typeof units !== "number" || !Number.isFinite(units)) return UNMEASURABLE;
  return nf.format(Math.round(units));
}

export function formatUsd(cost) {
  if (typeof cost !== "number" || !Number.isFinite(cost)) return UNMEASURABLE;
  // Sub-cent values keep four decimals rather than rounding to $0.00, which
  // would read as "free".
  return `$${cost > 0 && cost < 0.01 ? cost.toFixed(4) : cost.toFixed(2)}`;
}

/**
 * Summary tiles. `tone` colours the value by what the data MEANS rather than a
 * fixed status (the design system's StatCard tone semantics).
 */
export function summaryTiles(report) {
  const s = report?.summary || {};
  const c = report?.coverage || {};
  const tiles = [
    {
      key: "atRisk",
      label: "Akun di atas 90%",
      value: s.atRiskCount || 0,
      tone: s.atRiskCount > 0 ? "critical" : "low",
      hint: `dari ${s.accountCount || 0} akun`,
    },
    {
      key: "limitDays",
      label: "Hari kena limit (7h)",
      value: s.limitDaysThisWeek || 0,
      tone: s.limitDaysThisWeek >= 3 ? "critical" : s.limitDaysThisWeek > 0 ? "medium" : "low",
      hint: "berdasarkan sampel tersimpan",
    },
    {
      key: "measured",
      label: "Terukur penuh",
      value: s.measuredCount || 0,
      tone: "info",
      hint: "lewat Dakara Router",
    },
    {
      key: "unmeasured",
      label: "Hanya kuota",
      value: s.unmeasuredCount || 0,
      tone: "info",
      hint: "Desktop — hanya persen kuota, token & biaya tak terukur",
    },
    {
      key: "coverage",
      label: "Cakupan sampling",
      value: `${Math.round(c.percent || 0)}%`,
      tone: c.partial ? "medium" : "low",
      hint: `${c.samplesTaken || 0}/${c.samplesExpected || 0} sampel`,
    },
  ];

  // Only when there is something to report — a zero tile would be noise.
  if (s.failedReadCount > 0) {
    tiles.push({
      key: "failed",
      label: "Gagal dibaca",
      value: s.failedReadCount,
      tone: "high",
      hint: "token kedaluwarsa atau endpoint menolak",
    });
  }

  return tiles;
}
