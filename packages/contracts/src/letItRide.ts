import * as Schema from "effect/Schema";

import { ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const LET_IT_RIDE_MAX_DECISIONS = 50;

/** What a ride sent when a suggestion was on offer: the suggestion itself, or the person's own words. */
export const LetItRideDecision = Schema.Struct({
  suggestion: Schema.String,
  sent: Schema.String,
  /** The countdown sent it, so it shows nothing about the person. */
  auto: Schema.Boolean,
});
export type LetItRideDecision = typeof LetItRideDecision.Type;

export const LetItRideAskInput = Schema.Struct({
  threadId: ThreadId,
  suggestion: TrimmedNonEmptyString,
  decisions: Schema.Array(LetItRideDecision).check(Schema.isMaxLength(LET_IT_RIDE_MAX_DECISIONS)),
});
export type LetItRideAskInput = typeof LetItRideAskInput.Type;

/** The decision model's probabilities, from 0 to 1. */
export const LetItRideVerdict = Schema.Struct({
  needsPerson: Schema.Number,
  /** The agent wants a yes to its own favourite, or to a look, name or text it made up. */
  yourTaste: Schema.Number,
  hardToUndo: Schema.Number,
  movesForward: Schema.Number,
  wouldSend: Schema.Number,
});
export type LetItRideVerdict = typeof LetItRideVerdict.Type;

export class LetItRideError extends Schema.TaggedError<LetItRideError>()("LetItRideError", {
  reason: Schema.Literals(["not-set-up", "failed"]),
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}
