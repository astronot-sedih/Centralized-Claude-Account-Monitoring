// Usage rows -> workspace -> account tree for the bottom table of the dashboard.
//
// Pure: no DB, no file or network I/O. Plain objects in, plain objects out, so
// the daily email can reuse it without pulling in the persistence layer.

import { computeUnits } from "@/lib/monitoring/tokens.js";
import { UNASSIGNED } from "@/lib/monitoring/profileFilter.js";

const UNASSIGNED_NAME = "Tanpa workspace";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// getUsageHistory() nests the token counts INSIDE `row.tokens`. Flatten so
// computeUnits sees one shape; reading the top level scores zero units, which
// looks like "this person did no work" rather than like a bug.
function flatten(record) {
  const nested = record.tokens && typeof record.tokens === "object" ? record.tokens : null;
  return nested ? { ...record, ...nested } : record;
}

/**
 * @param {{rows: Array<object>, profileNames: object, connectionNames: object}} input
 *   profileNames:    connectionId -> workspace name
 *   connectionNames: connectionId -> account display name
 * @returns {{workspaces: Array<object>, totals: {requests: number, units: number, costUsd: number}, unmeasurableAccounts: number}}
 */
export function buildUsageTree({ rows = [], profileNames = {}, connectionNames = {} } = {}) {
  // Accounts keyed by connectionId, in first-seen order: traffic rows, then
  // accounts known only from the name maps (those have no traffic yet).
  const accounts = new Map();
  const ensure = (connectionId) => {
    if (!accounts.has(connectionId)) {
      accounts.set(connectionId, { connectionId, requests: 0, units: 0, costUsd: 0, measured: false });
    }
    return accounts.get(connectionId);
  };

  for (const r of rows) {
    const acc = ensure(r.connectionId);
    acc.requests += 1;
    acc.units += computeUnits(flatten(r));
    // The gateway priced each request when it recorded it; sum that, don't re-price.
    acc.costUsd += num(r.cost);
    acc.measured = true;
  }
  for (const id of [...Object.keys(profileNames), ...Object.keys(connectionNames)]) ensure(id);

  // Group accounts under their workspace. A connection with no profile name,
  // or whose connection no longer exists, lands in the unassigned workspace.
  const byWorkspace = new Map();
  for (const acc of accounts.values()) {
    const name = profileNames[acc.connectionId];
    const wsId = name ? name : UNASSIGNED;
    if (!byWorkspace.has(wsId)) {
      byWorkspace.set(wsId, { id: wsId, name: name ? name : UNASSIGNED_NAME, accounts: [] });
    }
    byWorkspace.get(wsId).accounts.push({
      connectionId: acc.connectionId,
      account: connectionNames[acc.connectionId] || acc.connectionId,
      requests: acc.requests,
      units: acc.measured ? acc.units : null,
      costUsd: acc.measured ? acc.costUsd : null,
      measurable: acc.measured,
    });
  }

  const workspaces = [...byWorkspace.values()].map((ws) => {
    const measured = ws.accounts.filter((a) => a.measurable);
    const measurable = measured.length > 0;
    return {
      id: ws.id,
      name: ws.name,
      requests: ws.accounts.reduce((s, a) => s + a.requests, 0),
      // null, not 0, when nothing in the workspace was measured.
      units: measurable ? measured.reduce((s, a) => s + a.units, 0) : null,
      costUsd: measurable ? measured.reduce((s, a) => s + a.costUsd, 0) : null,
      measurable,
      accounts: ws.accounts,
    };
  });

  // Measurable workspaces by cost descending; unmeasurable ones last.
  workspaces.sort((a, b) => {
    if (a.measurable !== b.measurable) return a.measurable ? -1 : 1;
    return (b.costUsd ?? 0) - (a.costUsd ?? 0);
  });

  const measuredAccounts = [...accounts.values()].filter((a) => a.measured);
  return {
    workspaces,
    totals: {
      requests: measuredAccounts.reduce((s, a) => s + a.requests, 0),
      units: measuredAccounts.reduce((s, a) => s + a.units, 0),
      costUsd: measuredAccounts.reduce((s, a) => s + a.costUsd, 0),
    },
    unmeasurableAccounts: [...accounts.values()].filter((a) => !a.measured).length,
  };
}
