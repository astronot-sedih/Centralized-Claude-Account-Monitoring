import fs from "node:fs";
import os from "os";
import {
  dataDirCandidates,
  migrateDataDir,
  NEW_APP_NAME,
} from "./dataDirMigration.js";

const APP_NAME = NEW_APP_NAME;

/**
 * The default data directory, migrating the old one across on first run.
 *
 * Resolved once per process and cached: the migration is a rename, and
 * calling it repeatedly would mean every caller races on the same paths.
 */
let cachedDefault = null;

function defaultDir() {
  if (cachedDefault) return cachedDefault;

  const { oldDir, newDir } = dataDirCandidates({
    platform: process.platform,
    appData: process.env.APPDATA,
    homedir: os.homedir(),
  });

  // Fails soft: on any error this returns the OLD directory, so the product
  // keeps reading data it can still reach rather than starting empty.
  cachedDefault = migrateDataDir({ oldDir, newDir }).dir;
  return cachedDefault;
}

export function getDataDir() {
  const configured = process.env.DATA_DIR;
  if (!configured) return defaultDir();

  // On Windows, ignore Unix-style absolute paths (e.g. /var/lib/...) that come
  // from a Linux-targeted .env or Docker config — they are not valid here.
  if (process.platform === "win32" && /^\//.test(configured)) {
    console.warn(`[DATA_DIR] '${configured}' is a Unix path on Windows → fallback to default`);
    return defaultDir();
  }

  try {
    fs.mkdirSync(configured, { recursive: true });
    return configured;
  } catch (e) {
    if (e?.code === "EACCES" || e?.code === "EPERM") {
      console.warn(`[DATA_DIR] '${configured}' not writable → fallback ~/.${APP_NAME}`);
      return defaultDir();
    }
    throw e;
  }
}

export const DATA_DIR = getDataDir();
