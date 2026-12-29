import type { LetItRideVerdict } from "@t3tools/contracts/letItRide";

/** Suggested prompts one ride may send in a row before it waits for a typed message. */
export const LET_IT_RIDE_MAX_SENDS = 10;
export const LET_IT_RIDE_COUNTDOWN_SECONDS = 5;

/** Why a ride handed the next message back to the person. */
export type LetItRideStop = "limit" | "risky" | "choice" | "taste" | "aimless" | "unlike";

/** Null when the suggestion can send itself. Agreeing to something lasting takes the least doubt. */
export function letItRideStop(verdict: LetItRideVerdict): LetItRideStop | null {
  if (verdict.hardToUndo >= 0.5) return "risky";
  if (verdict.yourTaste >= 0.7) return "taste";
  if (verdict.needsPerson >= 0.7) return "choice";
  if (verdict.movesForward < 0.5) return "aimless";
  return verdict.wouldSend < 0.4 ? "unlike" : null;
}
