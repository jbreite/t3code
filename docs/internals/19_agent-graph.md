# Agents and links

This fork adds two things to T3 Code: agents, which own threads, and links, which say what a thread came from and led to. T3's threads stay the source of truth. Nothing here copies a message.

## What is stored

`agents.sqlite`, beside T3's own database in the state directory. It is a separate file because T3 numbers its migrations and refuses a database with one it does not know, so a table of ours in T3's file would block every later upstream migration.

- `agents`: a name, what it looks after, and the user's rules. Main is an ordinary row, made first.
- `agent_threads`: the thread ids each agent owns. A thread is in one agent at most.
- `agent_links`: from, to, how it was made, an optional reason. Removing a link marks it removed, so reading the same thread again does not bring it back. Only the user connecting the two again does.
- `agent_event_cursors`: how far into T3's event log each follower has read.

Only the user writes rules. No agent tool can change an agent.

## How links are made

- **Started**: `AgentGraph` follows T3's `thread.created` events and links a thread to the one it was launched or forked from. Its first run goes through the whole log, so threads from before this fork get their links too. Subagents, side chats and workflow steps are left out.
- **Started, with a reason**: `t3_thread_launch` takes `agentId` and `reason`, and `create_threads` takes `reason`. Without an `agentId` the new thread joins the agent of the thread that started it.
- **Read**: `t3_thread_read` on another thread, with an optional `reason`. The first reason is kept. Reading back a thread you started, or were started by, adds nothing.
- **You**: connected by hand in a thread's details, to a thread or a web page.

Links only join threads of one environment.

## Where it touches T3

The code is in `apps/server/src/agentGraph`, `apps/web/src/components/agents` and `packages/contracts/src/agentGraph.ts`. T3's own files call it through `AgentHooks`, a `Context.Reference` whose default does nothing, so T3's layers and tests need no agents:

- `mcp/toolkits/project/handlers.ts` and `mcp/OrchestratorMcpService.ts` report a started thread, and `mcp/toolkits/orchestrator/handlers.ts` a read one.
- `orchestration-v2/ProviderTurnStartService.ts` puts the agent, its rules and the thread's links in front of the first message a provider thread gets, and again after the agent changes.
- `ws.ts`, `rpc.ts` and the permission maps carry the `agents.*` methods. `capabilities.agentGraph` tells a client whether to ask.
- `Sidebar.tsx` and `ThreadDetailsPanel.tsx` each mount one component.

## After merging upstream

A merge can be clean and still drop a hook, because the default does nothing. After `vp i`:

1. `vp run check:changed upstream/main` for types, lint, unused code, translations and the tests beside changed files.
2. In `apps/server`, `vp test run src/agentGraph src/provider/AgentContextBudget.test.ts src/mcp`. When only the budget differs, set `agentContextBudget.json` to the measured values.
3. `git grep -ci agentHooks -- apps/server/src/mcp apps/server/src/orchestration-v2` still names the four files above.
4. Start `vp run dev`, and see the agents in the sidebar.

Conflicts in `apps/web/src/i18n/translations`: take upstream's files, run `vp run i18n:generate` in `apps/web`, and put this fork's translations back from the previous commit.

## Not done

The mobile apps have no agents or links yet.
