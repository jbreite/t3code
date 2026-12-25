import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";

const migrations = {
  "1_AgentGraph": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      CREATE TABLE agents (
        position INTEGER PRIMARY KEY AUTOINCREMENT,
        agent_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        owns TEXT NOT NULL,
        rules TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `;
    yield* sql`
      CREATE TABLE agent_threads (
        thread_id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL REFERENCES agents (agent_id) ON DELETE CASCADE,
        assigned_at TEXT NOT NULL
      )
    `;
    yield* sql`CREATE INDEX idx_agent_threads_agent ON agent_threads (agent_id, assigned_at)`;
    // A removed link stays as a row, or the next read of that thread would record it again.
    yield* sql`
      CREATE TABLE agent_links (
        link_id TEXT PRIMARY KEY,
        from_kind TEXT NOT NULL,
        from_id TEXT NOT NULL,
        to_kind TEXT NOT NULL,
        to_id TEXT NOT NULL,
        how TEXT NOT NULL,
        reason TEXT,
        created_at TEXT NOT NULL,
        removed_at TEXT,
        UNIQUE (from_kind, from_id, to_kind, to_id)
      )
    `;
    yield* sql`CREATE INDEX idx_agent_links_to ON agent_links (to_kind, to_id)`;
    // How far into T3's event log each reader got, so a restart misses nothing.
    yield* sql`
      CREATE TABLE agent_event_cursors (
        event_type TEXT PRIMARY KEY,
        sequence INTEGER NOT NULL
      )
    `;
    yield* sql`
      INSERT INTO agents (agent_id, name, owns, rules, created_at, updated_at)
      VALUES (
        'main',
        'Main',
        'Anything no other agent owns',
        '',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      )
    `;
  }),
};

const layerSetup = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`PRAGMA busy_timeout = 5000;`;
    yield* sql`PRAGMA foreign_keys = ON;`;
    yield* sql`PRAGMA synchronous = NORMAL;`;
    yield* sql`PRAGMA journal_mode = WAL;`;
    yield* Migrator.make({})({ loader: Migrator.fromRecord(migrations) });
  }),
);

/**
 * A file of its own beside T3's. T3 numbers its migrations and refuses a database holding one it
 * does not know, so tables added there would clash with upstream's next one and lock out stock T3.
 */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    return Layer.provideMerge(
      layerSetup,
      NodeSqliteClient.layer({ filename: path.join(stateDir, "agents.sqlite") }),
    );
  }),
);

export const layerMemory = Layer.provideMerge(
  layerSetup,
  NodeSqliteClient.layer({ filename: ":memory:" }),
);
