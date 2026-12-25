import { createAgentEnvironmentAtoms } from "@t3tools/client-runtime/state/agents";
import type { Agent } from "@t3tools/contracts/agentGraph";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { connectionAtomRuntime } from "../connection/runtime";
import { useEnvironments } from "./environments";
import { useEnvironmentQuery } from "./query";

export const agentEnvironment = createAgentEnvironmentAtoms(connectionAtomRuntime);

/** The connected environments that keep agents; a server from before them is never asked. */
export function useAgentEnvironments() {
  const { environments } = useEnvironments();
  return environments.filter(
    (environment) =>
      environment.connection.phase === "connected" &&
      environment.serverConfig?.environment.capabilities.agentGraph === true,
  );
}

/** An environment's agents in the order the server gives them, or null until it answers. */
export function useAgents(environmentId: EnvironmentId | null): ReadonlyArray<Agent> | null {
  const list = useEnvironmentQuery(
    environmentId === null ? null : agentEnvironment.list({ environmentId, input: {} }),
  );
  return list.data?.agents ?? null;
}
