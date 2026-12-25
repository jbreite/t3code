import { AgentId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createFileRoute } from "@tanstack/react-router";

import { AgentPage } from "../components/agents/AgentPage";

export const Route = createFileRoute("/_chat/agents/$environmentId/$agentId")({
  component: AgentRoute,
});

function AgentRoute() {
  const params = Route.useParams();
  return (
    <AgentPage
      environmentId={EnvironmentId.make(params.environmentId)}
      agentId={AgentId.make(params.agentId)}
    />
  );
}
