import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { Agent } from "@t3tools/contracts/agentGraph";
import type { AgentId, EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { BotIcon, MessageSquareIcon, SquarePenIcon, Trash2Icon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { agentEnvironment, useAgents } from "../../state/agents";
import { useProject, useProjects, useQuietThreadShells } from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import { buildThreadRouteParams } from "../../threadRoutes";
import { PageEmptyState } from "../PageEmptyState";
import { ThreadRowLeadingStatus } from "../ThreadStatusIndicators";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { agentThreadRows } from "./agentThreadRows";
import { reportAgentFailure } from "./reportAgentFailure";

export function AgentPage({
  environmentId,
  agentId,
}: {
  readonly environmentId: EnvironmentId;
  readonly agentId: AgentId;
}) {
  const agents = useAgents(environmentId);
  const agent = agents?.find((candidate) => candidate.id === agentId);
  return (
    <SidebarInset
      {...workspaceAreaProps("agent", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1
          className="min-w-0 flex-1 truncate text-sm font-medium"
          dir={agent ? textDirection(agent.name) : undefined}
        >
          {agent?.name ?? <T>Agent</T>}
        </h1>
        {agent ? <NewAgentThreadButton environmentId={environmentId} agent={agent} /> : null}
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer>
          {agent ? (
            <>
              <AgentDetails key={agent.id} environmentId={environmentId} agent={agent} />
              <AgentThreads environmentId={environmentId} threadIds={agent.threadIds} />
            </>
          ) : agents === null ? null : (
            <PageEmptyState
              icon={<BotIcon />}
              title={<T>This agent is gone</T>}
              description={<T>It was deleted. Its threads are still in the list.</T>}
            />
          )}
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

function NewAgentThreadButton({
  environmentId,
  agent,
}: {
  readonly environmentId: EnvironmentId;
  readonly agent: Agent;
}) {
  const gt = useGT();
  const m = useMessages();
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const canAssign = useAtomValue(agentEnvironment.assignThread.permissionAtom(environmentId));
  const assignThread = useAtomCommand(agentEnvironment.assignThread, { reportFailure: false });
  const newThread = useNewThreadHandler();
  if (!canAssign || projects.length === 0) return null;

  const start = async (project: ScopedProjectRef) => {
    const draft = await newThread(project);
    if (draft === null) return;
    // A draft already has the id its thread will keep, so the agent has it from the first message.
    const result = await assignThread({
      environmentId,
      input: { threadId: draft.threadId, agentId: agent.id },
    });
    reportAgentFailure(result, gt`Could not give the thread to ${{ name: agent.name }}`, m);
  };

  const label = (
    <>
      <SquarePenIcon aria-hidden />
      <T>New thread</T>
    </>
  );
  const [only] = projects;
  if (projects.length === 1 && only) {
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => void start(scopeProjectRef(environmentId, only.id))}
      >
        {label}
      </Button>
    );
  }
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant="outline" />}>{label}</MenuTrigger>
      <MenuPopup align="end">
        {projects.map((project) => (
          <MenuItem
            key={project.id}
            onClick={() => void start(scopeProjectRef(environmentId, project.id))}
          >
            <span className="truncate" dir={textDirection(project.title)}>
              {project.title}
            </span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function AgentDetails({
  environmentId,
  agent,
}: {
  readonly environmentId: EnvironmentId;
  readonly agent: Agent;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const navigate = useNavigate();
  const canSave = useAtomValue(agentEnvironment.save.permissionAtom(environmentId));
  const save = useAtomCommand(agentEnvironment.save, { reportFailure: false });
  const remove = useAtomCommand(agentEnvironment.remove, { reportFailure: false });
  // Only what the user changed: the rest follows the server until it is saved.
  const [edits, setEdits] = useState<Partial<Pick<Agent, "name" | "owns" | "rules">>>({});
  const [busy, setBusy] = useState(false);
  const { name, owns, rules } = { ...agent, ...edits };
  const changed = name !== agent.name || owns !== agent.owns || rules !== agent.rules;

  const submit = async () => {
    if (busy || !changed || name.trim() === "") return;
    setBusy(true);
    const result = await save({
      environmentId,
      input: { id: agent.id, name: name.trim(), owns: owns.trim(), rules: rules.trim() },
    });
    setBusy(false);
    if (!reportAgentFailure(result, gt`Could not save the agent`, m)) return;
    // Text typed while this was saving stays an edit.
    setEdits((current) => ({
      ...(current.name === name ? {} : { name: current.name }),
      ...(current.owns === owns ? {} : { owns: current.owns }),
      ...(current.rules === rules ? {} : { rules: current.rules }),
    }));
  };

  const confirmDelete = async () => {
    const confirmed = await requestConfirmDialog(
      gt`Delete ${{ name: agent.name }}? Its threads and their links stay.`,
      { variant: "destructive" },
    );
    if (!confirmed) return;
    const result = await remove({ environmentId, input: { id: agent.id } });
    if (reportAgentFailure(result, gt`Could not delete the agent`, m)) {
      void navigate({ to: "/", replace: true });
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <AgentField id={`${id}-name`} label={<T>Name</T>}>
        <Input
          id={`${id}-name`}
          maxLength={60}
          disabled={!canSave}
          value={name}
          onChange={(event) => setEdits({ ...edits, name: event.target.value })}
        />
      </AgentField>
      <AgentField id={`${id}-owns`} label={<T>What it looks after</T>}>
        <Input
          id={`${id}-owns`}
          maxLength={300}
          disabled={!canSave}
          value={owns}
          onChange={(event) => setEdits({ ...edits, owns: event.target.value })}
        />
      </AgentField>
      <AgentField
        id={`${id}-rules`}
        label={<T>Rules</T>}
        description={<T>Each of its threads gets these. Only you can change them.</T>}
      >
        <Textarea
          id={`${id}-rules`}
          aria-describedby={`${id}-rules-description`}
          maxLength={8_000}
          disabled={!canSave}
          value={rules}
          onChange={(event) => setEdits({ ...edits, rules: event.target.value })}
        />
      </AgentField>
      {canSave ? (
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={busy || !changed || name.trim() === ""}>
            <T>Save</T>
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void confirmDelete()}>
            <Trash2Icon aria-hidden />
            <T>Delete agent</T>
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function AgentField({
  id,
  label,
  description,
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {description ? (
        <p id={`${id}-description`} className="text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}
      {children}
    </div>
  );
}

function AgentThreads({
  environmentId,
  threadIds,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadIds: ReadonlyArray<ThreadId>;
}) {
  const shells = useQuietThreadShells();
  // The shells leave out archived and older settled threads; the titles name those.
  const titles = useEnvironmentQuery(
    threadIds.length === 0
      ? null
      : orchestrationEnvironment.threadTitles({
          environmentId,
          input: { threadIds: [...threadIds] },
        }),
  );
  const rows = agentThreadRows({ environmentId, threadIds, shells, titles: titles.data });
  return (
    <section aria-labelledby="agent-threads-heading" className="flex flex-col gap-2">
      <h2 id="agent-threads-heading" className="text-sm font-medium">
        <T>Threads</T>
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>
            None yet. Start one here, or pick this agent in the details of a thread you already
            have.
          </T>
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 p-0">
          {rows.map(({ threadId, title, shell }) => (
            <li key={threadId}>
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams(scopeThreadRef(environmentId, threadId))}
                className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <MessageSquareIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate" dir={textDirection(title)}>
                  {title || <T>Untitled thread</T>}
                </span>
                {shell ? <AgentThreadMeta shell={shell} /> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AgentThreadMeta({ shell }: { readonly shell: EnvironmentThreadShell }) {
  const project = useProject(scopeProjectRef(shell.environmentId, shell.projectId));
  return (
    <>
      <ThreadRowLeadingStatus thread={shell} />
      {project ? (
        <span
          className="max-w-40 shrink-0 truncate text-xs text-muted-foreground"
          dir={textDirection(project.title)}
        >
          {project.title}
        </span>
      ) : null}
    </>
  );
}
