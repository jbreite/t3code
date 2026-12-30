import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import type * as Persistence from "../platform/persistence.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

/** An environment's decision model: where its key goes, and what it says about a suggestion. */
export function createDecisionModelEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | Persistence.EnvironmentCacheStore | R, E>,
) {
  const status = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:decision-model:status",
    tag: WS_METHODS.serverGetDecisionModel,
  });
  return {
    status,
    /** Saves a key that answered a decision, or removes the saved one with a null credential. */
    set: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:decision-model:set",
      tag: WS_METHODS.serverSetDecisionModel,
      onSettled: ({ environmentId }, registry) =>
        Effect.sync(() => registry.refresh(status({ environmentId, input: {} }))),
    }),
    // One answer per suggestion: asking again would spend the key on the same question.
    letItRide: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:decision-model:let-it-ride",
      tag: WS_METHODS.serverAskLetItRide,
      staleTimeMs: Number.POSITIVE_INFINITY,
      idleTtlMs: 5 * 60_000,
    }),
    recordChoice: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:decision-model:record-choice",
      tag: WS_METHODS.serverRecordLetItRide,
    }),
  };
}
