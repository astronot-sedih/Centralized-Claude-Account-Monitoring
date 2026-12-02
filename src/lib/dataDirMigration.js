// Moving the data directory from the old product name to the new one.
//
// The directory holds the ONLY copy of the monitoring database: profiles,
// connections, quota snapshots, usage history. A migration that half-finishes
// loses the lot, so every decision here is biased toward "leave it alone and
// keep using the old path" over "try something clever".
//
// Pure-ish: the filesystem calls are injectable so the decisions can be tested
// without touching a real home directory.

import fsDefault from "node:fs";
import path from "node:path";

export const OLD_APP_NAME = "9router";
export const NEW_APP_NAME = "Drouter";

/**
 * Both candidate directories for a platform.
 *
 * Windows uses APPDATA/<name>; everything else uses ~/.<name>. The leading
 * dot is part of the POSIX convention, not the name, which is why it is
 * applied here rather than baked into the constants.
 */
export function dataDirCandidates({ platform, appData, homedir }) {
  if (platform === "win32") {
    const base = appData || path.join(homedir, "AppData", "Roaming");
    return {
      oldDir: path.join(base, OLD_APP_NAME),
      newDir: path.join(base, NEW_APP_NAME),
    };
  }
  return {
    oldDir: path.join(homedir, `.${OLD_APP_NAME}`),
    newDir: path.join(homedir, `.${NEW_APP_NAME}`),
  };
}

/**
 * Decides what to do, without doing it.
 *
 * Separated from the move so the rule is testable and so a caller can log the
 * reason — a silent migration that picked the wrong directory is very hard to
 * diagnose after the fact.
 *
 * @returns {{action: "none"|"rename"|"use-new"|"use-old", dir: string, reason: string}}
 */
export function planDataDirMigration({ oldDir, newDir, fs = fsDefault }) {
  const oldExists = fs.existsSync(oldDir);
  const newExists = fs.existsSync(newDir);

  // Nothing to carry over: a fresh install starts on the new name.
  if (!oldExists && !newExists) {
    return { action: "none", dir: newDir, reason: "fresh install" };
  }

  // Already migrated, or installed fresh on the new name.
  if (!oldExists && newExists) {
    return { action: "use-new", dir: newDir, reason: "already on the new name" };
  }

  // The ordinary upgrade: one directory, carry it across.
  if (oldExists && !newExists) {
    return { action: "rename", dir: newDir, reason: "migrating from the old name" };
  }

  // Both exist: an old build and a new build have run on this machine, or a
  // previous migration was interrupted. Whichever is returned becomes the
  // live database and the other stops being read, so neither is touched.
  //
  // "Holds a database" beats "touched more recently". A directory can be
  // created and then left empty by a crashed migration, and its mtime would
  // be the newest of the two — following recency there would strand every
  // real snapshot in the other one.
  const hasDb = (dir) => {
    try {
      return fs.existsSync(path.join(dir, "db", "data.sqlite"));
    } catch {
      return false;
    }
  };
  const mtime = (dir) => {
    try {
      return fs.statSync(dir).mtimeMs;
    } catch {
      return 0;
    }
  };

  const oldHasDb = hasDb(oldDir);
  const newHasDb = hasDb(newDir);

  if (oldHasDb && !newHasDb) {
    return { action: "use-old", dir: oldDir, reason: "both exist; only the old one holds a database" };
  }
  if (newHasDb && !oldHasDb) {
    return { action: "use-new", dir: newDir, reason: "both exist; only the new one holds a database" };
  }

  // Two real databases, or two empty shells: the most recently written wins,
  // which is the one the user was last actually working in.
  if (oldHasDb && newHasDb) {
    return mtime(oldDir) > mtime(newDir)
      ? { action: "use-old", dir: oldDir, reason: "both hold a database; the old one was written more recently" }
      : { action: "use-new", dir: newDir, reason: "both hold a database; the new one was written more recently" };
  }

  return { action: "use-new", dir: newDir, reason: "both exist but neither holds a database" };
}

/**
 * Performs the planned move.
 *
 * Uses a single rename, which is atomic within a filesystem: the directory is
 * either fully at the old path or fully at the new one, never split. A
 * copy-then-delete could be interrupted halfway and leave two partial
 * databases with no way to tell which is whole.
 *
 * Fails SOFT: any error returns the old directory, so the product keeps
 * running on data it can still reach rather than starting empty.
 *
 * @returns {{dir: string, migrated: boolean, reason: string}}
 */
export function migrateDataDir({ oldDir, newDir, fs = fsDefault, log = console } = {}) {
  const plan = planDataDirMigration({ oldDir, newDir, fs });

  if (plan.action !== "rename") {
    return { dir: plan.dir, migrated: false, reason: plan.reason };
  }

  try {
    fs.renameSync(oldDir, newDir);
    log.log?.(`[DATA_DIR] moved ${oldDir} -> ${newDir}`);
    return { dir: newDir, migrated: true, reason: plan.reason };
  } catch (e) {
    const code = e?.code || e?.message;

    // Two failures worth telling apart, because the advice differs:
    //
    // EPERM/EBUSY — another process holds the directory open. On Windows that
    // is any running instance, and it is the NORMAL case during an upgrade:
    // the server migrates itself on the next start when nothing else has the
    // database. Retrying here would not help; the lock outlives this call.
    //
    // EXDEV — the paths are on different filesystems, where rename cannot be
    // atomic. A copy could be interrupted and leave two partial databases,
    // which is the one outcome worth avoiding, so this does not fall back to
    // copying either.
    //
    // Both stay on the old directory: the data is intact there, and starting
    // on an empty new one would look like total loss.
    const busy = code === "EPERM" || code === "EBUSY" || code === "EACCES";
    log.warn?.(
      busy
        ? `[DATA_DIR] ${oldDir} is in use by another process; staying on it. ` +
          `It will move to ${newDir} on the next start when nothing else holds it.`
        : `[DATA_DIR] could not move ${oldDir} -> ${newDir} (${code}); staying on the old path`
    );
    return { dir: oldDir, migrated: false, reason: `move failed: ${code}` };
  }
}
