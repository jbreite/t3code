import * as Schema from "effect/Schema";

import { RunId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Suggested prompts one ride may send in a row before it waits for a typed message. */
export const LET_IT_RIDE_MAX_SENDS = 10;
export const LET_IT_RIDE_COUNTDOWN_SECONDS = 5;

/** The person sent a message while a suggestion was on offer. The thread itself holds what they sent. */
export const LetItRideRecordInput = Schema.Struct({
  threadId: ThreadId,
  /** The run that ended with this suggestion. */
  runId: RunId,
  suggestion: TrimmedNonEmptyString.check(Schema.isMaxLength(2_000)),
});
export type LetItRideRecordInput = typeof LetItRideRecordInput.Type;

/** Why a ride handed the next message back to the person. */
export const LetItRideStop = Schema.Literals([
  "limit",
  "risky",
  "choice",
  "taste",
  "aimless",
  "unlike",
]);
export type LetItRideStop = typeof LetItRideStop.Type;

export const LetItRideStatus = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["waiting", "asking"]) }),
  Schema.Struct({ kind: Schema.Literal("counting"), secondsLeft: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal("stopped"), stop: LetItRideStop }),
  Schema.Struct({ kind: Schema.Literal("failed"), detail: Schema.String }),
]);
export type LetItRideStatus = typeof LetItRideStatus.Type;

export const LetItRideState = Schema.Struct({
  riding: Schema.Boolean,
  /** Suggestions sent since the last message the person sent. */
  sent: Schema.Int,
  status: LetItRideStatus,
});
export type LetItRideState = typeof LetItRideState.Type;

export const LetItRideSubscribeInput = Schema.Struct({ threadId: ThreadId });

export const LetItRideControlInput = Schema.Struct({
  threadId: ThreadId,
  /**
   * `hold` leaves suggestions to the person, who has started on an answer, until they send one or
   * `release` says the draft is gone. `send` skips the rest of the countdown. `retry` asks the
   * decision model again after it failed.
   */
  action: Schema.Literals(["start", "stop", "hold", "release", "send", "retry"]),
});
export type LetItRideControlInput = typeof LetItRideControlInput.Type;

export class LetItRideError extends Schema.TaggedError<LetItRideError>()("LetItRideError", {
  reason: Schema.Literals(["not-set-up", "failed"]),
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}
