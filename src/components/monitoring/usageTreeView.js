// View-model logic for UsageTreeTable, kept out of the JSX so it can be tested
// without a renderer.

import { UNMEASURABLE, formatUnits, formatUsd } from "@/lib/monitoring/view.js";

/**
 * Display strings for one row's numeric cells. A row with no gateway traffic
 * has nothing measured — including its request count, since "0" would read as
 * "did no work" when the person may well have used Claude Desktop.
 */
export function rowCells({ requests, units, costUsd, measurable }) {
  if (!measurable) {
    return { requests: UNMEASURABLE, units: UNMEASURABLE, cost: UNMEASURABLE };
  }
  return { requests: formatUnits(requests), units: formatUnits(units), cost: formatUsd(costUsd) };
}

/**
 * The TOTAL row. The API's totals are numbers (0, never null) even when nothing
 * was measured, so measurability has to be derived from the request count.
 */
export function totalRow(tree) {
  return { ...tree.totals, measurable: tree.totals.requests > 0 };
}

/**
 * Keyed on the request count, not on workspaces.length: workspaces with no
 * traffic are still emitted, so the table can have rows and no measurement.
 */
export function emptyMessage(tree) {
  if (tree?.totals?.requests > 0) return null;
  return "Belum ada traffic pada rentang ini. Angka hanya ada untuk pemakaian yang lewat Dakara Router.";
}
