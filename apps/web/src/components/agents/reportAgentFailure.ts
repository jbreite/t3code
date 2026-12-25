import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";

import type { MessageResolver } from "../../i18n/messages";
import { stackedThreadToast, toastManager } from "../ui/toast";

/** Says why a change to the agents did not go through. True when it did. */
export function reportAgentFailure<A, E>(
  result: AtomCommandResult<A, E>,
  title: string,
  resolve: MessageResolver,
): result is Extract<AtomCommandResult<A, E>, { readonly _tag: "Success" }> {
  if (result._tag === "Success") return true;
  if (!isAtomCommandInterrupted(result)) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: atomCommandFailureMessage(result, resolve),
      }),
    );
  }
  return false;
}
