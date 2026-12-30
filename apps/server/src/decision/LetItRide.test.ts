import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { runMigrations } from "../persistence/Migrations.ts";
import * as DecisionModel from "./DecisionModel.ts";
import * as LetItRide from "./LetItRide.ts";

const states: Array<Readonly<Record<string, unknown>>> = [];
const database = NodeSqliteClient.layer({ filename: ":memory:" });
const secrets = ServerSecretStore.layer.pipe(
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-let-it-ride-" })),
  Layer.provide(NodeServices.layer),
  Layer.provide(NodeCrypto.layer),
);
/** Answers every question with a maybe, and keeps what it was told. */
const gateway = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.sync(() => {
      const body =
        request.body._tag === "Uint8Array"
          ? JSON.parse(new TextDecoder().decode(request.body.body))
          : {};
      states.push(body.state);
      const answers = Object.fromEntries(
        Object.keys(body.questions).map((name) => [name, { noul: 0.5 }]),
      );
      return HttpClientResponse.fromWeb(request, Response.json({ answers }));
    }),
  ),
);
const model = DecisionModel.layerWithClient.pipe(Layer.provide(Layer.merge(secrets, gateway)));
const layer = it.layer(
  LetItRide.layer.pipe(
    Layer.provideMerge(Layer.merge(database, model)),
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-let-it-ride-" })),
    Layer.provideMerge(NodeServices.layer),
  ),
);

const addThread = (threadId: string, projectId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO orchestration_v2_projection_threads
        (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
          created_at, updated_at, payload_json)
      VALUES (${threadId}, ${projectId}, 't', 'codex', 'auto', 'default', '2026-01-01',
        '2026-01-01', '{}')
    `;
  });

/** One turn: what the person asked and, once it ran, what the agent answered. */
const addRun = (
  threadId: string,
  ordinal: number,
  status: string,
  asked: string,
  answered?: string,
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const runId = `${threadId}-${ordinal}`;
    const run = JSON.stringify({ startedAt: answered === undefined ? null : "2026-01-01" });
    yield* sql`
      INSERT INTO orchestration_v2_projection_runs
        (run_id, thread_id, ordinal, provider, status, requested_at, payload_json)
      VALUES (${runId}, ${threadId}, ${ordinal}, 'codex', ${status}, '2026-01-01', ${run})
    `;
    const items = [["user_message", asked], ...(answered ? [["assistant_message", answered]] : [])];
    for (const [index, [type, text]] of items.entries()) {
      const payload = JSON.stringify({ text, createdBy: "user", creationSource: "web" });
      yield* sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, ordinal, type, status, updated_at, payload_json)
        VALUES (${`${runId}-${type}`}, ${threadId}, ${runId}, ${ordinal * 10 + index}, ${type!},
          'completed', '2026-01-01', ${payload})
      `;
    }
  });

layer("LetItRide", (it) => {
  it.effect(
    "judges the run it was asked about, from this project's messages that still stand",
    () =>
      Effect.gen(function* () {
        yield* runMigrations();
        yield* addThread("here", "project");
        yield* addThread("elsewhere", "other-project");
        yield* addRun("elsewhere", 1, "completed", "OTHER PROJECT", "OTHER PROJECT");
        yield* addRun("here", 1, "rolled_back", "REWOUND", "REWOUND");
        yield* addRun("here", 2, "completed", "Build the page", "Built it. Should I commit?");
        yield* addRun("here", 3, "completed", "Commit it", "Committed.");
        yield* addRun("here", 4, "rolled_back", "REWOUND", "REWOUND");
        yield* addRun("here", 5, "cancelled", "NEVER RAN");

        const decisions = yield* DecisionModel.DecisionModel;
        yield* decisions.set({ credential: { gateway: "vercel", apiKey: "vc-key" } });
        states.length = 0;

        const ride = yield* LetItRide.LetItRide;
        const ask = (run: number) =>
          ride.ask({
            threadId: ThreadId.make("here"),
            runId: RunId.make(`here-${run}`),
            suggestion: "Commit it",
          });

        const record = (
          threadId: string,
          run: number,
          suggestion: string,
          sentBy: "person" | "ride",
        ) =>
          ride.record({
            threadId: ThreadId.make(threadId),
            runId: RunId.make(`${threadId}-${run}`),
            suggestion,
            sentBy,
          });
        yield* record("here", 2, "Show me first", "person");
        yield* record("elsewhere", 1, "OTHER PROJECT", "person");

        yield* ask(3);
        assert.lengthOf(states, 3);
        for (const state of states) assert.strictEqual(state.agent_ending, "Committed.");
        // The three requests go out together, so they are told apart by what they carry.
        const told = Object.assign({}, ...states);
        assert.deepEqual(told.person_asked, ["Build the page", "Commit it"]);
        assert.deepEqual(told.past_replies, [
          { agent_said: "Built it. Should I commit?", person_replied: "Commit it" },
        ]);
        assert.deepEqual(told.past_suggestions, [
          { suggested: "Show me first", person_sent: "Commit it" },
        ]);

        const error = yield* Effect.flip(ask(4));
        assert.strictEqual(error.reason, "failed");
        assert.lengthOf(states, 3);

        const sql = yield* SqlClient.SqlClient;
        yield* sql`
          UPDATE orchestration_v2_projection_threads SET deleted_at = '2026-01-02'
          WHERE thread_id = 'elsewhere'
        `;
        const unsent = ThreadId.make("unsent-draft");
        yield* ride.setException(unsent, false);
        yield* ride.setException(ThreadId.make("elsewhere"), false);
        yield* record("here", 3, "Commit it", "ride");
        assert.deepEqual(yield* ride.exceptions, new Map([[unsent, false]]));
        const { stateDir } = yield* ServerConfig.ServerConfig;
        const path = yield* Path.Path;
        const kept = yield* Effect.gen(function* () {
          const choices = yield* SqlClient.SqlClient;
          return yield* choices`
            SELECT run_id, sent_by, verdict IS NOT NULL AS judged FROM choices ORDER BY run_id
          `;
        }).pipe(
          Effect.provide(
            NodeSqliteClient.layer({
              filename: path.join(stateDir, "let-it-ride.sqlite"),
              readonly: true,
            }),
          ),
        );
        assert.deepEqual(kept, [
          { run_id: "here-2", sent_by: "person", judged: 0 },
          { run_id: "here-3", sent_by: "ride", judged: 1 },
        ]);
      }),
  );
});
