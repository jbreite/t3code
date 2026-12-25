import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { AgentId, EventId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { AgentThreadLinksResult } from "@t3tools/contracts/agentGraph";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { makeThread, threadCreatedEvent } from "../../testkit/PersistenceFixtures.ts";
import { makePersistenceLayers } from "../../testkit/PersistenceLayers.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as AgentGraph from "./AgentGraph.ts";
import * as AgentGraphDatabase from "./agentGraphDatabase.ts";
import { AgentHooks } from "./AgentHooks.ts";

const main = AgentId.make("main");
const thread = (name: string) => ThreadId.make(`thread:${name}`);

const createThread = Effect.fn("createThread")(function* (
  name: string,
  overrides: Partial<OrchestrationV2AppThread> = {},
) {
  const sink = yield* EventSink.EventSinkV2;
  const now = yield* DateTime.now;
  const id = thread(name);
  const created = makeThread(id, now, { title: name, ...overrides });
  yield* sink.write({ events: [threadCreatedEvent(`created:${name}`, created)] });
  return id;
});

const childOf = (parentThreadId: ThreadId, relationshipToParent: "fork" | "subagent") => ({
  lineage: { rootThreadId: parentThreadId, parentThreadId, relationshipToParent },
});

const names = (links: AgentThreadLinksResult["ledTo"]) =>
  links.map(({ title, how }) => `${title} (${how})`).toSorted();

/** The graph follows T3's log in the background; its own change signal says when it got there. */
const untilLedTo = Effect.fn("untilLedTo")(function* (
  threadId: ThreadId,
  expected: ReadonlyArray<string>,
) {
  const graph = yield* AgentGraph.AgentGraph;
  yield* graph.subscribeThreadLinks(threadId).pipe(
    Stream.takeUntil(({ ledTo }) => names(ledTo).join() === expected.join()),
    Stream.runDrain,
  );
});

const layerStores = Layer.mergeAll(
  makePersistenceLayers().layerAll,
  AgentGraphDatabase.layerMemory,
  NodeCrypto.layerSecureRandom,
);
const layer = AgentGraph.layerWithDatabase.pipe(Layer.provideMerge(layerStores));

it.layer(layer)("AgentGraph", (it) => {
  it.effect("links threads T3 says were started from another, and drops a deleted one", () =>
    Effect.gen(function* () {
      const root = yield* createThread("root");
      yield* createThread("launched", { launchedFrom: { threadId: root } });
      yield* createThread("subagent", childOf(root, "subagent"));
      const forked = yield* createThread("forked", childOf(root, "fork"));
      yield* untilLedTo(root, ["forked (started)", "launched (started)"]);

      const sink = yield* EventSink.EventSinkV2;
      const now = yield* DateTime.now;
      yield* sink.write({
        events: [
          {
            id: EventId.make("deleted:forked"),
            type: "thread.deleted",
            threadId: forked,
            occurredAt: now,
            payload: { ...makeThread(forked, now, childOf(root, "fork")), deletedAt: now },
          },
        ],
      });
      yield* untilLedTo(root, ["launched (started)"]);
    }),
  );

  it.effect("records a read once, with the first reason, and never against its own work", () =>
    Effect.gen(function* () {
      const graph = yield* AgentGraph.AgentGraph;
      const hooks = yield* AgentHooks;
      const source = yield* createThread("source");
      const reader = yield* createThread("reader");
      yield* hooks.read({ reader, source, reason: "  open any\nwork and take over " });
      yield* hooks.read({ reader, source, reason: "a later page of the same read" });
      const { cameFrom } = yield* graph.threadLinks(reader);
      assert.deepStrictEqual(names(cameFrom), ["source (read)"]);
      assert.strictEqual(cameFrom[0]?.reason, "open any work and take over");

      yield* hooks.read({ reader: source, source: reader });
      assert.deepStrictEqual((yield* graph.threadLinks(source)).cameFrom, []);

      // A removed link stays removed however often the thread is read again, until the user says so.
      yield* graph.disconnect(cameFrom[0]!.linkId);
      yield* hooks.read({ reader, source, reason: "again" });
      assert.deepStrictEqual((yield* graph.threadLinks(reader)).cameFrom, []);
      yield* graph.connect({
        from: { kind: "thread", threadId: source },
        to: { kind: "thread", threadId: reader },
        reason: null,
      });
      assert.deepStrictEqual(names((yield* graph.threadLinks(reader)).cameFrom), ["source (you)"]);
    }),
  );

  it.effect("keeps started work with its agent and tells the agent only what changed", () =>
    Effect.gen(function* () {
      const graph = yield* AgentGraph.AgentGraph;
      const hooks = yield* AgentHooks;
      const garden = yield* graph.save({ name: "Garden", owns: "The garden", rules: "Be brief." });
      const plan = yield* createThread("plan");
      yield* graph.assignThread({ threadId: plan, agentId: main });
      yield* hooks.started({ from: plan, to: thread("inherits") });
      const soil = yield* createThread("soil");
      yield* hooks.started({ from: plan, to: soil, reason: "Needs soil", agentId: garden.id });
      const { agents } = yield* graph.list();
      assert.deepStrictEqual(
        agents.map(({ name, threadIds }) => [name, [...threadIds].toSorted()]),
        [
          ["Main", [thread("inherits"), plan]],
          ["Garden", [soil]],
        ],
      );

      const told = yield* hooks.turnContext({ threadId: soil, lastToldAt: null });
      assert.include(told, "The user's rules for it:\nBe brief.");
      assert.include(told, "- Main (agentId main)");
      assert.include(told, 'Came from "plan" (threadId thread:plan): Needs soil');
      const later = "2999-01-01T00:00:00.000Z";
      assert.strictEqual(yield* hooks.turnContext({ threadId: soil, lastToldAt: later }), "");

      yield* graph.delete(garden.id);
      assert.strictEqual(yield* hooks.turnContext({ threadId: soil, lastToldAt: null }), "");
    }),
  );
});

it.effect("links what was started while the server was down", () =>
  Effect.gen(function* () {
    const root = yield* createThread("before");
    yield* createThread("first", { launchedFrom: { threadId: root } });
    yield* untilLedTo(root, ["first (started)"]).pipe(Effect.provide(AgentGraph.layerWithDatabase));
    yield* createThread("second", { launchedFrom: { threadId: root } });
    yield* untilLedTo(root, ["first (started)", "second (started)"]).pipe(
      Effect.provide(AgentGraph.layerWithDatabase),
    );
  }).pipe(Effect.provide(layerStores)),
);
