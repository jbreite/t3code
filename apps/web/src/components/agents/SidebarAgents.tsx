import { useAtomValue } from "@effect/atom-react";
import type { AgentId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useMatch, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { BotIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { agentEnvironment, useAgentEnvironments, useAgents } from "../../state/agents";
import { textDirection } from "../../textDirection";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../ui/sidebar";
import { NewAgentDialog } from "./NewAgentDialog";

/** The agents above the thread list, Main first. */
export function SidebarAgents() {
  const environments = useAgentEnvironments();
  return environments.map((environment) => (
    <EnvironmentAgents
      key={environment.environmentId}
      environmentId={environment.environmentId}
      label={environments.length > 1 ? environment.label : null}
    />
  ));
}

function EnvironmentAgents({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  /** Names the environment when more than one keeps agents. */
  readonly label: string | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const agents = useAgents(environmentId);
  const canSave = useAtomValue(agentEnvironment.save.permissionAtom(environmentId));
  const openAgentId = useMatch({
    from: "/_chat/agents/$environmentId/$agentId",
    shouldThrow: false,
    select: ({ params }) => (params.environmentId === environmentId ? params.agentId : null),
  });
  const [creating, setCreating] = useState(false);
  if (agents === null) return null;

  const open = (agentId: AgentId) => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/agents/$environmentId/$agentId", params: { environmentId, agentId } });
  };

  return (
    <SidebarGroup
      aria-label={label === null ? gt`Agents` : gt`Agents on ${{ label }}`}
      role="group"
    >
      <div className="flex min-h-7 items-center justify-between gap-2 ps-2">
        <span className="min-w-0 truncate text-xs font-medium text-muted-foreground" dir="auto">
          {label ?? <T>Agents</T>}
        </span>
        {canSave ? (
          <SharedTooltipTrigger
            label={<T>New agent</T>}
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`New agent`}
                onClick={() => setCreating(true)}
              />
            }
          >
            <PlusIcon aria-hidden />
          </SharedTooltipTrigger>
        ) : null}
      </div>
      <SidebarMenu>
        {agents.map((agent) => (
          <SidebarMenuItem key={agent.id}>
            <SidebarMenuButton
              size="sm"
              isActive={openAgentId === agent.id}
              aria-current={openAgentId === agent.id ? "page" : undefined}
              onClick={() => open(agent.id)}
            >
              <BotIcon aria-hidden />
              <span className="min-w-0 truncate" dir={textDirection(agent.name)}>
                {agent.name}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
      {creating ? (
        <NewAgentDialog
          environmentId={environmentId}
          onClose={() => setCreating(false)}
          onCreated={(agentId) => {
            setCreating(false);
            open(agentId);
          }}
        />
      ) : null}
    </SidebarGroup>
  );
}
