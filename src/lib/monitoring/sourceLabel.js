// The snapshot `source` value: did this account's traffic go through the
// router, or straight to Claude Desktop?
//
// The product was renamed, but the value stored in quotaSnapshots.source was
// not. Rewriting the existing rows would mean an UPDATE across months of
// history with no way back if it went wrong, and a half-applied rename would
// reclassify real traffic as unmeasurable — blanking the units and cost
// columns for every affected day.
//
// So reads accept BOTH spellings and writes use the new one. Old rows keep
// working, new rows carry the new name, and no history is touched.

/** What `source` is written as from now on. */
export const ROUTED = "drouter";

/** What it was written as before the rename. Still read, never written. */
export const ROUTED_LEGACY = "9router";

/** Traffic that never reached the router. Unchanged by the rename. */
export const DESKTOP = "desktop";

/**
 * Did this snapshot's traffic go through the router?
 *
 * The single place that answers it, so a new spelling can never be added in
 * one caller and forgotten in another — which is exactly how some rows would
 * start reading as unmeasurable while others did not.
 */
export function isRouted(source) {
  return source === ROUTED || source === ROUTED_LEGACY;
}

/**
 * Is this a value the monitoring override is allowed to set?
 *
 * The legacy spelling stays valid so an override saved before the rename is
 * still honoured rather than silently ignored.
 */
export function isValidSourceLabel(value) {
  return value === ROUTED || value === ROUTED_LEGACY || value === DESKTOP;
}
