import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** Agents and links, both live: a change made by an agent or another client arrives on its own. */
export function createAgentEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    list: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:agents:list",
      tag: WS_METHODS.agentsSubscribe,
    }),
    threadLinks: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:agents:thread-links",
      tag: WS_METHODS.agentsSubscribeThreadLinks,
    }),
    save: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agents:save",
      tag: WS_METHODS.agentsSave,
    }),
    remove: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agents:delete",
      tag: WS_METHODS.agentsDelete,
    }),
    assignThread: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agents:assign-thread",
      tag: WS_METHODS.agentsAssignThread,
    }),
    connect: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agents:connect",
      tag: WS_METHODS.agentsConnect,
    }),
    disconnect: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agents:disconnect",
      tag: WS_METHODS.agentsDisconnect,
    }),
  };
}
