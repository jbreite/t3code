import {
  Agent,
  type AgentAssignThreadInput,
  type AgentConnectInput,
  AgentGraphError,
  type AgentLinkHow,
  AgentLinkNeighbor,
  AgentLinkReason,
  type AgentLinkRef,
  type AgentListResult,
  type AgentSaveInput,
  type AgentThreadLinksResult,
} from "@t3tools/contracts/agentGraph";
import { AgentId, AgentLinkId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  type OrchestrationV2AppThread,
  type OrchestrationV2StoredEvent,
} from "@t3tools/contracts/orchestrationV2";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import * as Stream from "effect/Stream";

import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ServerActivation from "../serverActivation.ts";
import { AgentHooks } from "./AgentHooks.ts";
import * as AgentGraphDatabase from "./agentGraphDatabase.ts";
import { agentTurnContext } from "./agentTurnContext.ts";

const MAX_AGENTS = 50;
const MAX_LINKS_SHOWN = 100;

export class AgentGraph extends Context.Service<
  AgentGraph,
  {
    readonly list: () => Effect.Effect<AgentListResult, AgentGraphError>;
    readonly subscribeList: () => Stream.Stream<AgentListResult, AgentGraphError>;
    readonly save: (input: AgentSaveInput) => Effect.Effect<Agent, AgentGraphError>;
    /** Its threads stay in T3 and belong to no agent afterwards. */
    readonly delete: (id: AgentId) => Effect.Effect<void, AgentGraphError>;
    readonly assignThread: (input: AgentAssignThreadInput) => Effect.Effect<void, AgentGraphError>;
    readonly threadLinks: (
      threadId: ThreadId,
    ) => Effect.Effect<AgentThreadLinksResult, AgentGraphError>;
    readonly subscribeThreadLinks: (
      threadId: ThreadId,
    ) => Stream.Stream<AgentThreadLinksResult, AgentGraphError>;
    readonly connect: (input: AgentConnectInput) => Effect.Effect<void, AgentGraphError>;
    readonly disconnect: (linkId: AgentLinkId) => Effect.Effect<void, AgentGraphError>;
  }
>()("t3/agentGraph/AgentGraph") {}

const AgentRow = Schema.Struct({
  ...Agent.fields,
  threadIds: Schema.fromJsonString(Agent.fields.threadIds),
});
const NeighborRow = Schema.Struct({
  linkId: AgentLinkId,
  kind: Schema.Literals(["thread", "url"]),
  target: Schema.String,
  agentId: AgentLinkNeighbor.fields.agentId,
  how: AgentLinkNeighbor.fields.how,
  reason: AgentLinkNeighbor.fields.reason,
  at: AgentLinkNeighbor.fields.at,
});
const decodeAgents = Schema.decodeUnknownEffect(Schema.Array(AgentRow));
const decodeNeighbors = Schema.decodeUnknownEffect(Schema.Array(NeighborRow));

const fail = (message: string) => (cause: unknown) => new AgentGraphError({ message, cause });
const isAgentGraphError = Schema.is(AgentGraphError);
const keepAgentGraphError = (message: string) => (cause: unknown) =>
  isAgentGraphError(cause) ? cause : fail(message)(cause);

const refKey = (ref: AgentLinkRef) => (ref.kind === "thread" ? ref.threadId : ref.url);
const threadRef = (threadId: ThreadId): AgentLinkRef => ({ kind: "thread", threadId });

/** A reason an agent gave, cut to fit: a long one must not lose the link. */
const agentReason = (reason: string | undefined) => {
  const line = reason?.replace(/\s+/gu, " ").trim().slice(0, 300).trim();
  return line ? AgentLinkReason.make(line) : null;
};

/** The thread whose agent launched this one, or the one it was forked from, when it is on this machine. */
const startedBy = (thread: OrchestrationV2AppThread): ThreadId | null => {
  // Subagents, side chats and workflow steps live inside another thread's view, not beside it.
  if (!isListedThreadLineage(thread.lineage)) return null;
  if (thread.forkedFrom?.type === "run") return thread.forkedFrom.threadId;
  if (thread.lineage.parentThreadId !== null) return thread.lineage.parentThreadId;
  const { launchedFrom } = thread;
  return launchedFrom === undefined || launchedFrom.environmentId !== undefined
    ? null
    : launchedFrom.threadId;
};

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const eventSink = yield* EventSink.EventSinkV2;
  // Every change re-emits what a subscriber shows, so a slow one needs only the newest signal.
  const changes = yield* PubSub.sliding<void>(1);
  const notifyChanged = PubSub.publish(changes, undefined).pipe(Effect.asVoid);
  const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

  const following = <A>(read: Effect.Effect<A, AgentGraphError>) =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before reading so a change between the two is not lost.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(read),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => read)),
        );
      }),
    );

  const list = Effect.fn("AgentGraph.list")(
    function* () {
      const rows = yield* sql`
      SELECT agent_id AS "id", name, owns, rules, created_at AS "createdAt",
        updated_at AS "updatedAt",
        (
          SELECT json_group_array(thread_id)
          FROM (
            SELECT thread_id FROM agent_threads
            WHERE agent_threads.agent_id = agents.agent_id
            ORDER BY assigned_at DESC
          )
        ) AS "threadIds"
      FROM agents
      ORDER BY position
    `;
      return { agents: yield* decodeAgents(rows) };
    },
    Effect.mapError(fail("Could not read the agents.")),
  );

  const neighbors = Effect.fnUntraced(function* (threadId: ThreadId, side: "from" | "to") {
    const other = side === "from" ? sql.literal("from") : sql.literal("to");
    const own = side === "from" ? sql.literal("to") : sql.literal("from");
    const rows = yield* sql`
      SELECT link_id AS "linkId", ${other}_kind AS "kind", ${other}_id AS "target",
        agent_threads.agent_id AS "agentId", how, reason, created_at AS "at"
      FROM agent_links
      LEFT JOIN agent_threads
        ON ${other}_kind = 'thread' AND agent_threads.thread_id = ${other}_id
      WHERE ${own}_kind = 'thread' AND ${own}_id = ${threadId} AND removed_at IS NULL
      ORDER BY created_at DESC
      LIMIT ${MAX_LINKS_SHOWN}
    `;
    return yield* decodeNeighbors(rows);
  });

  const threadLinks = Effect.fn("AgentGraph.threadLinks")(
    function* (threadId: ThreadId) {
      const cameFrom = yield* neighbors(threadId, "from");
      const ledTo = yield* neighbors(threadId, "to");
      // T3 owns titles; reading them here keeps this file free of a copy that goes stale.
      const titles = yield* projections.getThreadTitles(
        [...cameFrom, ...ledTo].flatMap((row) =>
          row.kind === "thread" ? [ThreadId.make(row.target)] : [],
        ),
      );
      const toNeighbors = (
        rows: ReadonlyArray<typeof NeighborRow.Type>,
      ): ReadonlyArray<AgentLinkNeighbor> =>
        rows.flatMap(({ kind, target, ...row }): ReadonlyArray<AgentLinkNeighbor> => {
          if (kind === "url") return [{ ...row, ref: { kind, url: target }, title: null }];
          const title = titles[ThreadId.make(target)];
          // A thread that was never sent, or that T3 no longer has, cannot be opened.
          return title === undefined
            ? []
            : [{ ...row, ref: { kind, threadId: ThreadId.make(target) }, title }];
        });
      return { cameFrom: toNeighbors(cameFrom), ledTo: toNeighbors(ledTo) };
    },
    Effect.mapError(fail("Could not read this thread's links.")),
  );

  const save = Effect.fn("AgentGraph.save")(
    function* (input: AgentSaveInput) {
      const now = yield* nowIso;
      const id = input.id ?? AgentId.make(`agent:${yield* random.uuidV4()}`);
      if (input.id === undefined) {
        const { agents } = yield* list();
        if (agents.length >= MAX_AGENTS) {
          return yield* new AgentGraphError({
            message: `There are already ${MAX_AGENTS} agents. Delete one first.`,
          });
        }
        yield* sql`
        INSERT INTO agents (agent_id, name, owns, rules, created_at, updated_at)
        VALUES (${id}, ${input.name}, ${input.owns}, ${input.rules}, ${now}, ${now})
      `;
      } else {
        yield* sql`
        UPDATE agents
        SET name = ${input.name}, owns = ${input.owns}, rules = ${input.rules}, updated_at = ${now}
        WHERE agent_id = ${id}
      `;
      }
      yield* notifyChanged;
      const saved = (yield* list()).agents.find((agent) => agent.id === id);
      if (saved === undefined) {
        return yield* new AgentGraphError({ message: "That agent no longer exists." });
      }
      return saved;
    },
    Effect.mapError(keepAgentGraphError("Could not save the agent.")),
  );

  const remove = Effect.fn("AgentGraph.delete")(
    function* (id: AgentId) {
      yield* sql`DELETE FROM agents WHERE agent_id = ${id}`;
      yield* notifyChanged;
    },
    Effect.mapError(fail("Could not delete the agent.")),
  );

  const assignThread = Effect.fn("AgentGraph.assignThread")(
    function* ({ threadId, agentId }: AgentAssignThreadInput) {
      const now = yield* nowIso;
      yield* agentId === null
        ? sql`DELETE FROM agent_threads WHERE thread_id = ${threadId}`
        : sql`
          INSERT INTO agent_threads (thread_id, agent_id, assigned_at)
          VALUES (${threadId}, ${agentId}, ${now})
          ON CONFLICT (thread_id) DO UPDATE
          SET agent_id = excluded.agent_id, assigned_at = excluded.assigned_at
          WHERE agent_threads.agent_id <> excluded.agent_id
        `;
      yield* notifyChanged;
    },
    Effect.mapError(fail("Could not move the thread to that agent.")),
  );

  const insertLink = Effect.fnUntraced(function* (input: {
    readonly from: AgentLinkRef;
    readonly to: AgentLinkRef;
    readonly how: AgentLinkHow;
    readonly reason: string | null;
    readonly at: string;
  }) {
    const id = AgentLinkId.make(`agent-link:${yield* random.uuidV4()}`);
    const { from, to, how, reason, at } = input;
    yield* how === "you"
      ? sql`
          INSERT INTO agent_links (link_id, from_kind, from_id, to_kind, to_id, how, reason, created_at)
          VALUES (${id}, ${from.kind}, ${refKey(from)}, ${to.kind}, ${refKey(to)}, ${how}, ${reason}, ${at})
          ON CONFLICT (from_kind, from_id, to_kind, to_id) DO UPDATE
          SET how = CASE WHEN removed_at IS NULL THEN how ELSE excluded.how END,
            reason = COALESCE(excluded.reason, reason), removed_at = NULL
        `
      : // An automatic link never undoes a removal, and only fills in a reason nobody gave yet.
        sql`
          INSERT INTO agent_links (link_id, from_kind, from_id, to_kind, to_id, how, reason, created_at)
          VALUES (${id}, ${from.kind}, ${refKey(from)}, ${to.kind}, ${refKey(to)}, ${how}, ${reason}, ${at})
          ON CONFLICT (from_kind, from_id, to_kind, to_id) DO UPDATE
          SET reason = COALESCE(reason, excluded.reason)
        `;
  });

  const connect = Effect.fn("AgentGraph.connect")(
    function* (input: AgentConnectInput) {
      if (input.from.kind === input.to.kind && refKey(input.from) === refKey(input.to)) {
        return yield* new AgentGraphError({ message: "A thread can't be linked to itself." });
      }
      yield* insertLink({ ...input, how: "you", at: yield* nowIso });
      yield* notifyChanged;
    },
    Effect.mapError(keepAgentGraphError("Could not connect these.")),
  );

  const disconnect = Effect.fn("AgentGraph.disconnect")(
    function* (linkId: AgentLinkId) {
      yield* sql`UPDATE agent_links SET removed_at = ${yield* nowIso} WHERE link_id = ${linkId}`;
      yield* notifyChanged;
    },
    Effect.mapError(fail("Could not remove the link.")),
  );

  const recordStarted = Effect.fn("AgentGraph.recordStarted")(function* (input: {
    readonly from: ThreadId;
    readonly to: ThreadId;
    readonly reason: string | null;
    readonly at: string;
    readonly agentId?: AgentId | undefined;
  }) {
    if (input.from === input.to) return;
    yield* insertLink({
      from: threadRef(input.from),
      to: threadRef(input.to),
      how: "started",
      reason: input.reason,
      at: input.at,
    });
    // New work stays with whoever started it, unless the launch names another agent.
    yield* input.agentId === undefined
      ? sql`
          INSERT OR IGNORE INTO agent_threads (thread_id, agent_id, assigned_at)
          SELECT ${input.to}, agent_id, ${input.at} FROM agent_threads WHERE thread_id = ${input.from}
        `
      : sql`
          INSERT OR REPLACE INTO agent_threads (thread_id, agent_id, assigned_at)
          VALUES (${input.to}, ${input.agentId}, ${input.at})
        `;
    yield* notifyChanged;
  });

  const recordRead = Effect.fn("AgentGraph.recordRead")(function* (input: {
    readonly reader: ThreadId;
    readonly source: ThreadId;
    readonly reason: string | null;
  }) {
    if (input.reader === input.source) return;
    // A thread that reads back what it started is following its own work, not drawing on another's.
    const reverse = yield* sql`
      SELECT 1 FROM agent_links
      WHERE from_kind = 'thread' AND from_id = ${input.reader}
        AND to_kind = 'thread' AND to_id = ${input.source}
    `;
    if (reverse.length > 0) return;
    // Agents page through a thread, so most reads change nothing.
    const known = yield* sql<{ readonly reason: string | null }>`
      SELECT reason FROM agent_links
      WHERE from_kind = 'thread' AND from_id = ${input.source}
        AND to_kind = 'thread' AND to_id = ${input.reader}
    `;
    if (known[0] !== undefined && (known[0].reason !== null || input.reason === null)) return;
    yield* insertLink({
      from: threadRef(input.source),
      to: threadRef(input.reader),
      how: "read",
      reason: input.reason,
      at: yield* nowIso,
    });
    yield* notifyChanged;
  });

  const forgetThread = Effect.fn("AgentGraph.forgetThread")(function* (threadId: ThreadId) {
    yield* sql`DELETE FROM agent_threads WHERE thread_id = ${threadId}`;
    yield* sql`
      DELETE FROM agent_links
      WHERE (from_kind = 'thread' AND from_id = ${threadId})
        OR (to_kind = 'thread' AND to_id = ${threadId})
    `;
    yield* notifyChanged;
  });

  /** Follows one kind of event from where the last run stopped; the first run reads all of them. */
  const follow = Effect.fn("AgentGraph.follow")(
    function* (
      eventType: "thread.created" | "thread.deleted",
      apply: (
        stored: OrchestrationV2StoredEvent,
      ) => Effect.Effect<void, SqlError.SqlError | ProjectionStore.ProjectionStoreV2Error>,
    ) {
      const cursor = yield* sql<{ readonly sequence: number }>`
        SELECT sequence FROM agent_event_cursors WHERE event_type = ${eventType}
      `;
      yield* eventSink.stream({ afterSequence: cursor[0]?.sequence ?? 0, eventType }).pipe(
        Stream.runForEach((stored) =>
          apply(stored).pipe(
            Effect.andThen(sql`
              INSERT INTO agent_event_cursors (event_type, sequence)
              VALUES (${eventType}, ${stored.sequence})
              ON CONFLICT (event_type) DO UPDATE SET sequence = excluded.sequence
            `),
          ),
        ),
      );
    },
    (effect, eventType) =>
      effect.pipe(
        Effect.catch((cause) =>
          Effect.logWarning("agent-graph.follow-stopped", { eventType }).pipe(
            Effect.annotateLogs({ cause }),
          ),
        ),
      ),
  );

  yield* ServerActivation.forkParked(
    follow("thread.created", ({ event }) => {
      if (event.type !== "thread.created") return Effect.void;
      const from = startedBy(event.payload);
      const to = event.payload.id;
      if (from === null) return Effect.void;
      return projections.getThreadTitles([from, to]).pipe(
        Effect.flatMap((existing) =>
          // Replaying an old log must not bring back threads deleted since.
          existing[from] === undefined || existing[to] === undefined
            ? Effect.void
            : recordStarted({
                from,
                to,
                reason: null,
                at: DateTime.formatIso(event.occurredAt),
              }),
        ),
      );
    }),
  );
  yield* ServerActivation.forkParked(
    follow("thread.deleted", ({ event }) => forgetThread(event.threadId)),
  );

  const turnContext = Effect.fn("AgentGraph.turnContext")(function* (input: {
    readonly threadId: ThreadId;
    readonly lastToldAt: string | null;
  }) {
    const rows = yield* sql<{ readonly agentId: string; readonly changedAt: string }>`
      SELECT agents.agent_id AS "agentId", MAX(assigned_at, updated_at) AS "changedAt"
      FROM agent_threads JOIN agents USING (agent_id)
      WHERE thread_id = ${input.threadId}
    `;
    const membership = rows[0];
    if (membership === undefined) return "";
    if (input.lastToldAt !== null && membership.changedAt <= input.lastToldAt) return "";
    const { agents } = yield* list();
    const agent = agents.find(({ id }) => id === membership.agentId);
    if (agent === undefined) return "";
    return agentTurnContext({ agent, agents, links: yield* threadLinks(input.threadId) });
  });

  // Links and agents help a run; a fault in them must never stop one.
  const quietly = <A>(name: string, fallback: A) =>
    Effect.catch((cause: unknown) =>
      Effect.logWarning(`agent-graph.${name}-failed`).pipe(
        Effect.annotateLogs({ cause }),
        Effect.as(fallback),
      ),
    );

  return Context.make(
    AgentGraph,
    AgentGraph.of({
      list,
      subscribeList: () => following(list()),
      save,
      delete: remove,
      assignThread,
      threadLinks,
      subscribeThreadLinks: (threadId) => following(threadLinks(threadId)),
      connect,
      disconnect,
    }),
  ).pipe(
    Context.add(AgentHooks, {
      started: ({ from, to, reason, agentId }) =>
        nowIso.pipe(
          Effect.flatMap((at) =>
            recordStarted({ from, to, reason: agentReason(reason), at, agentId }),
          ),
          quietly("started", undefined),
        ),
      read: ({ reader, source, reason }) =>
        recordRead({ reader, source, reason: agentReason(reason) }).pipe(
          quietly("read", undefined),
        ),
      hasAgent: (agentId) =>
        list().pipe(
          Effect.map(({ agents }) => agents.some(({ id }) => id === agentId)),
          quietly("has-agent", false),
        ),
      turnContext: (input) => turnContext(input).pipe(quietly("turn-context", "")),
    }),
  );
});

/** Needs a database of its own; `layer` opens the one beside T3's. */
export const layerWithDatabase = Layer.effectContext(make);

export const layer = layerWithDatabase.pipe(Layer.provide(AgentGraphDatabase.layer));
