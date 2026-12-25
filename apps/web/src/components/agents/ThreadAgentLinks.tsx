import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { Agent, AgentLinkNeighbor } from "@t3tools/contracts/agentGraph";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CornerDownRightIcon,
  CornerLeftUpIcon,
  GlobeIcon,
  Link2Icon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { agentEnvironment, useAgentEnvironments, useAgents } from "../../state/agents";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "../chat/threadDetailsPanelStyles";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ConnectThreadDialog } from "./ConnectThreadDialog";
import { reportAgentFailure } from "./reportAgentFailure";

/** The agent a thread belongs to, what it came from and what it led to. */
export function ThreadAgentLinks({
  environmentId,
  threadId,
  isDraft,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** Nothing can lead to or from a draft yet, but its agent can be picked. */
  readonly isDraft: boolean;
}) {
  const offered = useAgentEnvironments().some(
    (environment) => environment.environmentId === environmentId,
  );
  return offered ? (
    <OfferedThreadAgentLinks environmentId={environmentId} threadId={threadId} isDraft={isDraft} />
  ) : null;
}

function OfferedThreadAgentLinks({
  environmentId,
  threadId,
  isDraft,
}: Parameters<typeof ThreadAgentLinks>[0]) {
  const gt = useGT();
  const agents = useAgents(environmentId);
  const links = useEnvironmentQuery(
    isDraft ? null : agentEnvironment.threadLinks({ environmentId, input: { threadId } }),
  );
  const canConnect = useAtomValue(agentEnvironment.connect.permissionAtom(environmentId));
  const [connecting, setConnecting] = useState(false);
  const connectRef = useRef<HTMLButtonElement>(null);
  if (agents === null) return null;
  const groups = [
    { id: "came-from", title: gt`Came from`, links: links.data?.cameFrom ?? [] },
    { id: "led-to", title: gt`Led to`, links: links.data?.ledTo ?? [] },
  ] as const;

  return (
    <div className="border-b border-border/65">
      <ThreadDetailsSection
        headingId="thread-details-agent-heading"
        title={gt`Agent`}
        separated={false}
        actions={
          canConnect && !isDraft ? (
            <SharedTooltipTrigger
              label={<T>Connect to another thread or page</T>}
              render={
                <ThreadDetailsControl
                  ref={connectRef}
                  size="icon-xs"
                  variant="ghost"
                  part="icon"
                  aria-label={gt`Connect to another thread or page`}
                  onClick={() => setConnecting(true)}
                />
              }
            >
              <Link2Icon aria-hidden className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null
        }
      >
        <div>
          <ThreadAgentPicker environmentId={environmentId} threadId={threadId} agents={agents} />
          {groups.map((group) =>
            group.links.length === 0 ? null : (
              <div key={group.id} role="group" aria-labelledby={`thread-details-${group.id}`}>
                <h4
                  id={`thread-details-${group.id}`}
                  className="px-2.5 pt-2 pb-1 text-2xs font-medium text-muted-foreground select-none"
                >
                  {group.title}
                </h4>
                <ul className="m-0 max-h-[13.5rem] list-none overflow-y-auto p-0">
                  {group.links.map((link) => (
                    <ThreadLinkRow
                      key={link.linkId}
                      environmentId={environmentId}
                      link={link}
                      agentName={agents.find((agent) => agent.id === link.agentId)?.name ?? null}
                      direction={group.id}
                    />
                  ))}
                </ul>
              </div>
            ),
          )}
        </div>
      </ThreadDetailsSection>
      {connecting ? (
        <ConnectThreadDialog
          environmentId={environmentId}
          threadId={threadId}
          finalFocus={connectRef}
          onClose={() => setConnecting(false)}
        />
      ) : null}
    </div>
  );
}

const NO_AGENT = "";

function ThreadAgentPicker({
  environmentId,
  threadId,
  agents,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly agents: ReadonlyArray<Agent>;
}) {
  const gt = useGT();
  const m = useMessages();
  const canAssign = useAtomValue(agentEnvironment.assignThread.permissionAtom(environmentId));
  const assignThread = useAtomCommand(agentEnvironment.assignThread, { reportFailure: false });
  const owner = agents.find((agent) => agent.threadIds.includes(threadId));

  const assign = async (value: string) => {
    const agentId = agents.find((agent) => agent.id === value)?.id ?? null;
    const result = await assignThread({ environmentId, input: { threadId, agentId } });
    reportAgentFailure(result, gt`Could not change the thread's agent`, m);
  };

  return (
    <Menu>
      <MenuTrigger
        disabled={!canAssign}
        render={
          <ThreadDetailsControl
            size="sm"
            variant="ghost"
            part="select"
            aria-label={
              owner ? gt`Agent: ${{ name: owner.name }}` : gt`No agent. Choose one for this thread.`
            }
          />
        }
      >
        <BotIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
        <span
          className={cn(THREAD_DETAILS_PANEL_LABEL_CLASS, "min-w-0 flex-1 truncate")}
          dir={owner ? textDirection(owner.name) : undefined}
        >
          {owner?.name ?? <T>No agent</T>}
        </span>
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup value={owner?.id ?? NO_AGENT} onValueChange={(value) => void assign(value)}>
          {agents.map((agent) => (
            <MenuRadioItem key={agent.id} value={agent.id}>
              <span className="truncate" dir={textDirection(agent.name)}>
                {agent.name}
              </span>
            </MenuRadioItem>
          ))}
          <MenuRadioItem value={NO_AGENT}>
            <T>No agent</T>
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function ThreadLinkRow({
  environmentId,
  link,
  agentName,
  direction,
}: {
  readonly environmentId: EnvironmentId;
  readonly link: AgentLinkNeighbor;
  readonly agentName: string | null;
  readonly direction: "came-from" | "led-to";
}) {
  const gt = useGT();
  const m = useMessages();
  const canDisconnect = useAtomValue(agentEnvironment.disconnect.permissionAtom(environmentId));
  const disconnect = useAtomCommand(agentEnvironment.disconnect, { reportFailure: false });
  const { ref } = link;
  const title = ref.kind === "url" ? ref.url : link.title || gt`Untitled thread`;
  const why =
    link.reason ??
    (link.how === "you"
      ? gt`You connected them`
      : link.how === "read"
        ? direction === "came-from"
          ? gt`This thread read it`
          : gt`It read this thread`
        : direction === "came-from"
          ? gt`It started this thread`
          : gt`This thread started it`);
  const detail = agentName === null ? why : `${agentName} · ${why}`;
  const Icon =
    ref.kind === "url"
      ? GlobeIcon
      : direction === "came-from"
        ? CornerLeftUpIcon
        : CornerDownRightIcon;

  const remove = async () => {
    const result = await disconnect({ environmentId, input: { linkId: link.linkId } });
    reportAgentFailure(result, gt`Could not remove the link`, m);
  };

  return (
    <li className="group relative flex items-center rounded-lg">
      <SharedTooltipTrigger
        side="left"
        label={
          <>
            <span className="block font-medium wrap-anywhere" dir={textDirection(title)}>
              {title}
            </span>
            <span className="block text-muted-foreground" dir={textDirection(detail)}>
              {detail}
            </span>
          </>
        }
        render={
          <ThreadDetailsControl
            size="sm"
            variant="ghost"
            part="row"
            multiline
            render={
              ref.kind === "url" ? (
                <a href={ref.url} target="_blank" rel="noopener noreferrer" />
              ) : (
                <Link
                  to="/$environmentId/$threadId"
                  params={buildThreadRouteParams(scopeThreadRef(environmentId, ref.threadId))}
                />
              )
            }
          />
        }
      >
        <Icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
        <span className="min-w-0 flex-1">
          <span className="block truncate" dir={textDirection(title)}>
            {title}
          </span>
          <span
            className="block truncate text-2xs font-normal text-muted-foreground"
            dir={textDirection(detail)}
          >
            {detail}
          </span>
        </span>
      </SharedTooltipTrigger>
      {canDisconnect ? (
        <div className="pointer-events-none absolute end-1 top-1/2 -translate-y-1/2 opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            side="left"
            label={<T>Remove link</T>}
            render={
              <ThreadDetailsControl
                size="icon-xs"
                variant="ghost"
                part="icon"
                aria-label={gt`Remove the link to ${{ title }}`}
                onClick={() => void remove()}
              />
            }
          >
            <XIcon aria-hidden className="size-3.5" />
          </SharedTooltipTrigger>
        </div>
      ) : null}
    </li>
  );
}
