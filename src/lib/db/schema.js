// ⚠️ AGENT/DEV: Bump this by +1 EVERY TIME you change the schema below
// (add/remove/alter a table, column, or index in TABLES). It drives the
// pre-change safety backup in migrate.js: when the stored version is lower,
// one lightweight DB backup is taken before applying schema changes. Forgetting
// to bump only skips that backup — it does NOT break the additive auto-sync.
export const SCHEMA_VERSION = 3;

export const PRAGMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 30000000;
PRAGMA cache_size = -64000;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
`;

// Declarative current schema. Used by syncSchemaFromTables() to
// auto-add missing tables/columns/indexes after versioned migrations.
// For destructive changes (drop/rename/type-change), write a migration file.
export const TABLES = {
  _meta: {
    columns: {
      key: "TEXT PRIMARY KEY",
      value: "TEXT NOT NULL",
    },
  },
  settings: {
    columns: {
      id: "INTEGER PRIMARY KEY CHECK (id = 1)",
      data: "TEXT NOT NULL",
    },
  },
  providerConnections: {
    columns: {
      id: "TEXT PRIMARY KEY",
      provider: "TEXT NOT NULL",
      authType: "TEXT NOT NULL",
      name: "TEXT",
      email: "TEXT",
      priority: "INTEGER",
      isActive: "INTEGER DEFAULT 1",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pc_provider ON providerConnections(provider)",
      "CREATE INDEX IF NOT EXISTS idx_pc_provider_active ON providerConnections(provider, isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pc_priority ON providerConnections(provider, priority)",
    ],
  },
  providerNodes: {
    columns: {
      id: "TEXT PRIMARY KEY",
      type: "TEXT",
      name: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_pn_type ON providerNodes(type)"],
  },
  proxyPools: {
    columns: {
      id: "TEXT PRIMARY KEY",
      isActive: "INTEGER DEFAULT 1",
      testStatus: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pp_active ON proxyPools(isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pp_status ON proxyPools(testStatus)",
    ],
  },
  apiKeys: {
    columns: {
      id: "TEXT PRIMARY KEY",
      key: "TEXT UNIQUE NOT NULL",
      name: "TEXT",
      machineId: "TEXT",
      isActive: "INTEGER DEFAULT 1",
      createdAt: "TEXT NOT NULL",
      // Per-key access control. Additive columns, picked up by
      // syncSchemaFromTables() on boot; existing rows read as unrestricted (0).
      accessRestricted: "INTEGER DEFAULT 0",
      accessAllow: "TEXT",
      // Hard-pins this key to one provider connection, so a teammate's traffic
      // can only ever land on their own account and usage is attributed to the
      // right person. NULL = unpinned = today's behaviour.
      pinnedConnectionId: "TEXT",
      note: "TEXT",
      // Per-key usage limit (USD or tokens per reset period) + expiry; null = none.
      limitType: "TEXT",
      limitValue: "REAL",
      limitReset: "TEXT",
      expiresAt: "TEXT",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_ak_key ON apiKeys(key)"],
  },
  combos: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT UNIQUE NOT NULL",
      kind: "TEXT",
      models: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_combo_name ON combos(name)"],
  },
  kv: {
    columns: {
      scope: "TEXT NOT NULL",
      key: "TEXT NOT NULL",
      value: "TEXT NOT NULL",
    },
    primaryKey: "PRIMARY KEY (scope, key)",
    indexes: ["CREATE INDEX IF NOT EXISTS idx_kv_scope ON kv(scope)"],
  },
  thinkingCache: {
    columns: {
      key: "TEXT PRIMARY KEY",
      kind: "TEXT NOT NULL",
      expiresAt: "INTEGER NOT NULL",
      sizeBytes: "INTEGER NOT NULL",
      payload: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_thinking_expiry ON thinkingCache(expiresAt, sizeBytes)"],
  },
  usageHistory: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      apiKey: "TEXT",
      endpoint: "TEXT",
      promptTokens: "INTEGER DEFAULT 0",
      completionTokens: "INTEGER DEFAULT 0",
      cost: "REAL DEFAULT 0",
      status: "TEXT",
      tokens: "TEXT",
      meta: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_uh_ts ON usageHistory(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_uh_provider ON usageHistory(provider)",
      "CREATE INDEX IF NOT EXISTS idx_uh_model ON usageHistory(model)",
      "CREATE INDEX IF NOT EXISTS idx_uh_conn ON usageHistory(connectionId)",
      "CREATE INDEX IF NOT EXISTS idx_uh_key_ts ON usageHistory(apiKey, timestamp)",
    ],
  },
  usageDaily: {
    columns: {
      dateKey: "TEXT PRIMARY KEY",
      data: "TEXT NOT NULL",
    },
  },
  // A profile is a PERSON — the teammate who owns a Claude connection. It
  // exists so usage can be read per owner rather than per connection id,
  // which is what the report is actually about.
  //
  // Connections point at a profile by id (providerConnections.data holds
  // profileId) rather than the profile holding a list, so assigning one is a
  // single connection write and deleting a profile cannot leave a stale list.
  profiles: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT NOT NULL",
      // Lowercased name, kept unique: "Rafli" and "rafli" would be
      // indistinguishable in a filter dropdown.
      nameKey: "TEXT NOT NULL UNIQUE",
      // The claude.ai member this profile stands for, when it was synced from
      // the organization. Deliberately NOT unique and nullable: profiles made
      // by hand before the sync existed have none, and a UNIQUE constraint
      // would make the whole sync fail on one duplicate rather than skip it.
      email: "TEXT",
      note: "TEXT",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_profiles_name ON profiles(nameKey)",
    ],
  },
  // One row per account per quota read. Trend ("hit the limit on 5 of 7 days")
  // is only answerable from a history, and the Claude quota API reports a
  // point-in-time percentage with no past.
  quotaSnapshots: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      capturedAt: "TEXT NOT NULL",
      // Local date in the configured timezone, not UTC: a UTC boundary would
      // split an Indonesian working day in half.
      dateKey: "TEXT NOT NULL",
      connectionId: "TEXT NOT NULL",
      provider: "TEXT NOT NULL",
      accountEmail: "TEXT",
      accountName: "TEXT",
      plan: "TEXT",
      source: "TEXT",
      // Verbatim JSON of the usage service's quotas object. Anthropic adds and
      // removes windows (per-model weeklies appeared mid-flight), so typed
      // columns would need a migration each time.
      quotas: "TEXT",
      extraUsage: "TEXT",
      resetCredits: "TEXT",
      // 0 = the read failed. Persisted, never dropped: "we could not read this
      // account" is reportable, and a missing row would understate usage.
      ok: "INTEGER DEFAULT 1",
      errorMessage: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_qs_captured ON quotaSnapshots(capturedAt DESC)",
      "CREATE INDEX IF NOT EXISTS idx_qs_conn ON quotaSnapshots(connectionId, capturedAt DESC)",
      "CREATE INDEX IF NOT EXISTS idx_qs_datekey ON quotaSnapshots(dateKey)",
    ],
  },
  requestDetails: {
    columns: {
      id: "TEXT PRIMARY KEY",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      status: "TEXT",
      data: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_rd_ts ON requestDetails(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_rd_provider ON requestDetails(provider)",
      "CREATE INDEX IF NOT EXISTS idx_rd_model ON requestDetails(model)",
      "CREATE INDEX IF NOT EXISTS idx_rd_conn ON requestDetails(connectionId)",
    ],
  },
};

export function buildCreateTableSql(name, def) {
  const cols = Object.entries(def.columns).map(([k, v]) => `${k} ${v}`);
  if (def.primaryKey) cols.push(def.primaryKey);
  return `CREATE TABLE IF NOT EXISTS ${name} (${cols.join(", ")})`;
}
