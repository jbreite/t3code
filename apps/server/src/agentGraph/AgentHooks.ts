import type { AgentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

/**
 * Where T3's own services meet agents and links. A reference with a default keeps upstream's
 * layers and tests working without the agent graph, so merges stay small.
 */
export class AgentHooks extends Context.Reference<{
  /** Records that one thread's agent started another, and puts the new thread in `agentId`. */
  readonly started: (input: {
    readonly from: ThreadId;
    readonly to: ThreadId;
    readonly reason?: string | undefined;
    readonly agentId?: AgentId | undefined;
  }) => Effect.Effect<void>;
  readonly read: (input: {
    readonly reader: ThreadId;
    readonly source: ThreadId;
    readonly reason?: string | undefined;
  }) => Effect.Effect<void>;
  readonly hasAgent: (agentId: AgentId) => Effect.Effect<boolean>;
  /**
   * What a turn's agent is told about whose work this is. Empty when the thread is in no agent, or
   * when nothing changed since `lastToldAt`, the start of the provider thread's previous run.
   */
  readonly turnContext: (input: {
    readonly threadId: ThreadId;
    readonly lastToldAt: string | null;
  }) => Effect.Effect<string>;
}>("t3/agentGraph/AgentHooks", {
  defaultValue: () => ({
    started: () => Effect.void,
    read: () => Effect.void,
    hasAgent: () => Effect.succeed(false),
    turnContext: () => Effect.succeed(""),
  }),
}) {}
