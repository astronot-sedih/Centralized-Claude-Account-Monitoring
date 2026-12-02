import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import {
  dataDirCandidates,
  planDataDirMigration,
  migrateDataDir,
  OLD_APP_NAME,
  NEW_APP_NAME,
} from "../../src/lib/dataDirMigration.js";

// A fake filesystem: `dirs` are the paths that exist, `dbs` the ones holding
// a database, `times` their mtimes.
const fakeFs = ({ dirs = [], dbs = [], times = {}, renameThrows = null } = {}) => ({
  existsSync: (p) => dirs.includes(p) || dbs.includes(p),
  statSync: (p) => ({ mtimeMs: times[p] ?? 0 }),
  renameSync: () => { if (renameThrows) throw renameThrows; },
});

const OLD = path.join("/home/u", `.${OLD_APP_NAME}`);
const NEW = path.join("/home/u", `.${NEW_APP_NAME}`);
const dbOf = (d) => path.join(d, "db", "data.sqlite");

describe("dataDirCandidates", () => {
  it("uses APPDATA on Windows", () => {
    const appData = "C:/AppData";
    const r = dataDirCandidates({ platform: "win32", appData, homedir: "C:/u" });
    expect(r.oldDir).toBe(path.join(appData, OLD_APP_NAME));
    expect(r.newDir).toBe(path.join(appData, NEW_APP_NAME));
  });

  it("uses a dotted home directory elsewhere", () => {
    // path.join uses the HOST separator, so the expectation is built the same
    // way rather than hardcoding "/" — otherwise this passes on CI and fails
    // on a Windows machine for a reason that has nothing to do with the code.
    const r = dataDirCandidates({ platform: "linux", homedir: "/home/u" });
    expect(r.oldDir).toBe(path.join("/home/u", `.${OLD_APP_NAME}`));
    expect(r.newDir).toBe(path.join("/home/u", `.${NEW_APP_NAME}`));
  });
});

describe("planDataDirMigration", () => {
  it("starts a fresh install on the new name", () => {
    const p = planDataDirMigration({ oldDir: OLD, newDir: NEW, fs: fakeFs() });
    expect(p).toMatchObject({ action: "none", dir: NEW });
  });

  it("migrates when only the old one exists", () => {
    const p = planDataDirMigration({ oldDir: OLD, newDir: NEW, fs: fakeFs({ dirs: [OLD] }) });
    expect(p).toMatchObject({ action: "rename", dir: NEW });
  });

  it("stays put once migrated", () => {
    const p = planDataDirMigration({ oldDir: OLD, newDir: NEW, fs: fakeFs({ dirs: [NEW] }) });
    expect(p).toMatchObject({ action: "use-new", dir: NEW });
  });

  describe("when both exist", () => {
    it("prefers the one that actually holds a database", () => {
      // The empty one is NEWER here. Following recency would strand every
      // real snapshot in the other directory.
      const fs = fakeFs({
        dirs: [OLD, NEW],
        dbs: [dbOf(OLD)],
        times: { [OLD]: 100, [NEW]: 999 },
      });
      const p = planDataDirMigration({ oldDir: OLD, newDir: NEW, fs });
      expect(p).toMatchObject({ action: "use-old", dir: OLD });
      expect(p.reason).toMatch(/only the old one holds a database/);
    });

    it("prefers the new one when only it holds a database", () => {
      const fs = fakeFs({ dirs: [OLD, NEW], dbs: [dbOf(NEW)] });
      expect(planDataDirMigration({ oldDir: OLD, newDir: NEW, fs })).toMatchObject({
        action: "use-new", dir: NEW,
      });
    });

    it("falls back to recency when both hold a database", () => {
      const fs = fakeFs({
        dirs: [OLD, NEW],
        dbs: [dbOf(OLD), dbOf(NEW)],
        times: { [OLD]: 900, [NEW]: 100 },
      });
      const p = planDataDirMigration({ oldDir: OLD, newDir: NEW, fs });
      expect(p).toMatchObject({ action: "use-old", dir: OLD });
      expect(p.reason).toMatch(/written more recently/);
    });

    it("never proposes deleting either directory", () => {
      // Both may hold real snapshots; losing one is unrecoverable.
      const fs = fakeFs({ dirs: [OLD, NEW], dbs: [dbOf(OLD), dbOf(NEW)] });
      const p = planDataDirMigration({ oldDir: OLD, newDir: NEW, fs });
      expect(["use-old", "use-new"]).toContain(p.action);
    });
  });
});

describe("migrateDataDir", () => {
  it("renames in one call, so the move cannot half-finish", () => {
    const fs = fakeFs({ dirs: [OLD] });
    const spy = vi.spyOn(fs, "renameSync");
    const r = migrateDataDir({ oldDir: OLD, newDir: NEW, fs, log: {} });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ dir: NEW, migrated: true });
  });

  it("stays on the old directory when the move fails", () => {
    // EXDEV means the paths are on different filesystems, where rename is not
    // atomic. Keeping the old path leaves the data reachable; starting on the
    // new one would look like total loss.
    const fs = fakeFs({ dirs: [OLD], renameThrows: Object.assign(new Error("x"), { code: "EXDEV" }) });
    const r = migrateDataDir({ oldDir: OLD, newDir: NEW, fs, log: {} });
    expect(r).toMatchObject({ dir: OLD, migrated: false });
    expect(r.reason).toMatch(/EXDEV/);
  });

  it("explains a locked directory as retryable, not as a failure", async () => {
    // EPERM on Windows means a running instance holds the directory. That is
    // the normal case mid-upgrade: the next start migrates it. Saying only
    // "could not move" would read as something the user must repair.
    const fs = fakeFs({ dirs: [OLD], renameThrows: Object.assign(new Error("x"), { code: "EPERM" }) });
    const warn = vi.fn();
    const r = migrateDataDir({ oldDir: OLD, newDir: NEW, fs, log: { warn } });
    expect(r).toMatchObject({ dir: OLD, migrated: false });
    expect(warn.mock.calls[0][0]).toMatch(/in use by another process/);
    expect(warn.mock.calls[0][0]).toMatch(/next start/);
  });

  it("does not touch the filesystem when there is nothing to move", () => {
    const fs = fakeFs({ dirs: [NEW] });
    const spy = vi.spyOn(fs, "renameSync");
    migrateDataDir({ oldDir: OLD, newDir: NEW, fs, log: {} });
    expect(spy).not.toHaveBeenCalled();
  });
});
