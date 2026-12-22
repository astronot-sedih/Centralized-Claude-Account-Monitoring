// Leaf module, no imports: client components read this, and importing it from
// claudeWeb/activity.js would ship the claude.ai scraping client to the browser.

/**
 * The periods the dashboard offers, mirroring the Usage page's control.
 *
 * `days` is how far back the window reaches from the window's last day.
 * 1 means that day alone.
 */
export const ACTIVITY_PERIODS = Object.freeze([
  { value: "day", label: "1 Hari", days: 1 },
  { value: "7d", label: "7D", days: 7 },
  { value: "30d", label: "30D", days: 30 },
  { value: "mtd", label: "Bulan ini", days: null },
]);
