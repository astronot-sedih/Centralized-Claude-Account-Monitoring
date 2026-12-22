// GET /api/monitoring/usage-tree?period=day|7d|30d|mtd
//
// Gateway usage and cost over a period, as a workspace -> account tree.
//
// Auth: covered by dashboardGuard's deny-by-default rule for /api/*, so it
// must stay off PUBLIC_API_PATHS.

import { NextResponse } from "next/server";
import { getUsageHistory } from "@/lib/db/repos/usageRepo.js";
import { listProfiles, getConnectionProfileMap } from "@/lib/db/repos/profilesRepo.js";
import { getProviderConnections } from "@/lib/localDb";
import { ACTIVITY_PERIODS, activityWindow } from "@/lib/monitoring/claudeWeb/activity.js";
import { monitorSettingsFromEnv } from "@/lib/monitoring/mailer.js";
import { dateKeyFor } from "@/lib/monitoring/clock.js";
import { buildUsageTree } from "@/lib/monitoring/usageTree.js";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = { "Cache-Control": "no-store" };
const DAY_MS = 86400000;

const shiftDays = (dateKey, n) =>
  new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export async function GET(request) {
  try {
    const period = new URL(request.url).searchParams.get("period") ?? "7d";
    if (!ACTIVITY_PERIODS.some((p) => p.value === period)) {
      return NextResponse.json({ error: "invalid period" }, { status: 400, headers: NO_STORE });
    }

    const { timeZone } = monitorSettingsFromEnv();
    const { startDate, endDate, days } = activityWindow(period, dateKeyFor(new Date(), timeZone));

    // +/- 1 day because the stored timestamp is a UTC instant and the date keys
    // are local, so a local day straddles two UTC days.
    const [history, profiles, assignments, connections] = await Promise.all([
      getUsageHistory({
        provider: "claude",
        startDate: `${shiftDays(startDate, -1)}T00:00:00.000Z`,
        endDate: `${shiftDays(endDate, 1)}T23:59:59.999Z`,
      }),
      listProfiles(),
      getConnectionProfileMap(),
      getProviderConnections(),
    ]);

    const rows = history.filter((row) => {
      // Unattributed traffic is dropped, so TOTAL is not all gateway spend.
      if (!row.connectionId) return false;
      const dateKey = dateKeyFor(new Date(row.timestamp), timeZone);
      return dateKey >= startDate && dateKey <= endDate;
    });

    // Every key of these maps becomes an account in the tree, so only live
    // Claude connections may go in.
    const connectionNames = {};
    for (const c of connections) {
      if (c.provider === "claude") connectionNames[c.id] = c.name || c.email || c.id;
    }
    const workspaceById = Object.fromEntries(profiles.map((p) => [p.id, p.name]));
    const profileNames = {};
    for (const [connectionId, profileId] of Object.entries(assignments)) {
      if (connectionId in connectionNames && workspaceById[profileId]) {
        profileNames[connectionId] = workspaceById[profileId];
      }
    }

    const tree = buildUsageTree({ rows, profileNames, connectionNames });
    return NextResponse.json({ period, startDate, endDate, days, ...tree }, { headers: NO_STORE });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE });
  }
}
