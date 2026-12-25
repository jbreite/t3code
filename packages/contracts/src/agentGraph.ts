import * as Schema from "effect/Schema";

import {
  AgentId,
  AgentLinkId,
  IsoDateTime,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";

/** One lasting owner of an area of work. Not a provider's coding agent, which only runs its threads. */
export const Agent = Schema.Struct({
  id: AgentId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
  /** One line: what it looks after. */
  owns: TrimmedString.check(Schema.isMaxLength(300)),
  /** How the user wants its work done. Only the user writes these. */
  rules: TrimmedString.check(Schema.isMaxLength(8_000)),
  /** Every thread is in at most one agent. */
  threadIds: Schema.Array(ThreadId),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Agent = typeof Agent.Type;

export const AgentLinkRef = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("thread"), threadId: ThreadId }),
  Schema.Struct({
    kind: Schema.Literal("url"),
    url: Schema.String.check(Schema.isMaxLength(2_000), Schema.isPattern(/^https?:\/\/\S+$/iu)),
  }),
]);
export type AgentLinkRef = typeof AgentLinkRef.Type;

/** `started` and `read` are recorded by the server as they happen; `you` is one the user made. */
export const AgentLinkHow = Schema.Literals(["started", "read", "you"]);
export type AgentLinkHow = typeof AgentLinkHow.Type;

export const AgentLinkReason = TrimmedNonEmptyString.check(Schema.isMaxLength(300));

export const AgentLink = Schema.Struct({
  id: AgentLinkId,
  from: AgentLinkRef,
  to: AgentLinkRef,
  how: AgentLinkHow,
  /** Null when nothing said why at the time; never made up afterwards. */
  reason: Schema.NullOr(AgentLinkReason),
  at: IsoDateTime,
});
export type AgentLink = typeof AgentLink.Type;

/** One end of a link as a thread sees it, with what a client needs to name the other end. */
export const AgentLinkNeighbor = Schema.Struct({
  linkId: AgentLinkId,
  ref: AgentLinkRef,
  /** The other thread's title now. Null for a page, whose address names it. */
  title: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(AgentId),
  how: AgentLinkHow,
  reason: Schema.NullOr(Schema.String),
  at: IsoDateTime,
});
export type AgentLinkNeighbor = typeof AgentLinkNeighbor.Type;

export const AgentListInput = Schema.Struct({});
export type AgentListInput = typeof AgentListInput.Type;

export const AgentListResult = Schema.Struct({ agents: Schema.Array(Agent) });
export type AgentListResult = typeof AgentListResult.Type;

export const AgentSaveInput = Schema.Struct({
  /** Omit to make a new agent. */
  id: Schema.optional(AgentId),
  name: Agent.fields.name,
  owns: Agent.fields.owns,
  rules: Agent.fields.rules,
});
export type AgentSaveInput = typeof AgentSaveInput.Type;

export const AgentDeleteInput = Schema.Struct({ id: AgentId });
export type AgentDeleteInput = typeof AgentDeleteInput.Type;

export const AgentAssignThreadInput = Schema.Struct({
  threadId: ThreadId,
  /** Null takes the thread out of its agent. */
  agentId: Schema.NullOr(AgentId),
});
export type AgentAssignThreadInput = typeof AgentAssignThreadInput.Type;

export const AgentThreadLinksInput = Schema.Struct({ threadId: ThreadId });
export type AgentThreadLinksInput = typeof AgentThreadLinksInput.Type;

export const AgentThreadLinksResult = Schema.Struct({
  cameFrom: Schema.Array(AgentLinkNeighbor),
  ledTo: Schema.Array(AgentLinkNeighbor),
});
export type AgentThreadLinksResult = typeof AgentThreadLinksResult.Type;

export const AgentConnectInput = Schema.Struct({
  from: AgentLinkRef,
  to: AgentLinkRef,
  reason: Schema.NullOr(AgentLinkReason),
});
export type AgentConnectInput = typeof AgentConnectInput.Type;

export const AgentDisconnectInput = Schema.Struct({ linkId: AgentLinkId });
export type AgentDisconnectInput = typeof AgentDisconnectInput.Type;

export class AgentGraphError extends Schema.TaggedError<AgentGraphError>()("AgentGraphError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
