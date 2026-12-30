import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  LET_IT_RIDE_COUNTDOWN_SECONDS,
  LET_IT_RIDE_MAX_SENDS,
  type LetItRideControlInput,
  type LetItRideStatus,
  type LetItRideStop,
} from "@t3tools/contracts/letItRide";
import { msg, useGT } from "gt-react";
import { ArrowUpIcon, FastForwardIcon, HandIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import type { MessageResolver } from "../../i18n/messages";
import { decisionModelEnvironment } from "../../state/decisionModel";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { DecisionModelDialog } from "../settings/DecisionModelDialog";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

const WAITING: LetItRideStatus = { kind: "waiting" };

/** The server rides, open window or not. This shows what it is doing and passes on the clicks. */
export function useLetItRide(input: {
  readonly threadRef: ScopedThreadRef;
  readonly runId: RunId | null;
  readonly suggestion: string | null;
  /** The person is writing or dictating an answer, or dismissed the suggestion. */
  readonly takenOver: boolean;
}) {
  const [settingUp, setSettingUp] = useState(false);
  const held = useRef<{ threadId: ThreadId; runId: RunId | null } | null>(null);
  const { runId, suggestion, takenOver } = input;
  const { environmentId, threadId } = input.threadRef;
  const recordChoice = useAtomCommand(decisionModelEnvironment.recordChoice, {
    label: "record suggested prompt choice",
    reportFailure: false,
  });
  const sendControl = useAtomCommand(decisionModelEnvironment.controlLetItRide, {
    label: "let it ride",
  });
  const control = useStableCallback((action: LetItRideControlInput["action"]) => {
    void sendControl({ environmentId, input: { threadId, action } });
  });

  // Null on servers without a decision model, which offer no ride.
  const model = useEnvironmentQuery(
    decisionModelEnvironment.status({ environmentId, input: {} }),
  ).data;
  const ride = useEnvironmentQuery(
    model === null
      ? null
      : decisionModelEnvironment.letItRide({ environmentId, input: { threadId } }),
  ).data;
  const riding = ride?.riding === true;

  const canRide = model?.connection != null;

  // Sent while the agent still works and in threads that don't ride yet: the suggestion may come once nobody has this open.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- typing, Tab, dictation, stash and other windows all fill the draft, and any of them takes the thread over from the server
  useEffect(() => {
    if (!canRide) return;
    const heldHere = held.current?.threadId === threadId;
    if (takenOver) {
      // Again for each run: a message from another device ends the hold, but not this draft.
      if (heldHere && held.current?.runId === runId) return;
      held.current = { threadId, runId };
      control("hold");
    } else if (heldHere) {
      held.current = null;
      control("release");
    }
  }, [canRide, takenOver, runId, threadId, control]);

  return {
    riding,
    sent: ride?.sent ?? 0,
    status: riding && !takenOver ? ride.status : WAITING,
    offered: ride !== null && !riding,
    begin: () => (model?.connection ? control("start") : setSettingUp(true)),
    end: () => control("stop"),
    retry: () => control("retry"),
    sendNow: () => control("send"),
    setup: settingUp ? (
      <DecisionModelDialog
        environmentId={environmentId}
        connection={model?.connection ?? null}
        onSaved={() => control("start")}
        close={() => setSettingUp(false)}
      />
    ) : null,
    onSent: (text: string) => {
      if (!model?.connection || runId === null || suggestion === null || text.trim() === "") return;
      void recordChoice({ environmentId, input: { threadId, runId, suggestion } });
    },
  };
}

/** Takes the send button's place beside a suggestion in an empty composer, so nothing sends unseen. */
export function LetItRideSendButton({
  seconds,
  onSend,
}: {
  readonly seconds: number;
  readonly onSend: () => void;
}) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={gt`Send suggested prompt now`}
          className="relative isolate flex h-9 shrink-0 cursor-pointer items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full bg-message-action ps-3.5 pe-2.5 font-medium text-message-action-foreground text-sm tabular-nums shadow-message-action/24 shadow-xs outline-none hover:bg-message-action-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:h-8"
          onPointerDown={(event) => event.preventDefault()}
          onClick={onSend}
        />
      }
      label={gt`Send now`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 -z-10 origin-right bg-black/20 transition-transform duration-300 ease-out motion-reduce:transition-none rtl:origin-left"
        style={{ transform: `scaleX(${1 - seconds / LET_IT_RIDE_COUNTDOWN_SECONDS})` }}
      />
      <span className="@max-[380px]/composer-surface:hidden">{gt`Sending in ${{ seconds }}`}</span>
      <span className="hidden @max-[380px]/composer-surface:inline">{seconds}</span>
      <ArrowUpIcon className="size-4" aria-hidden="true" />
    </SharedTooltipTrigger>
  );
}

/** Starts and ends a ride. Narrow composers keep only the icon. */
export function LetItRideToggle({
  riding,
  paused,
  sent,
  onClick,
}: {
  readonly riding: boolean;
  readonly paused: boolean;
  readonly sent: number;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const label = !riding
    ? gt`Send suggested prompts for you`
    : sent > 0
      ? gt`Letting it ride, ${{ sent }} sent. Click to stop`
      : gt`Letting it ride. Click to stop`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="sm"
          variant="ghost-muted"
          aria-label={riding ? label : gt`Let it ride`}
          aria-pressed={riding}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onClick}
        />
      }
      label={label}
    >
      <FastForwardIcon className={riding && !paused ? "text-message-action" : undefined} />
      <span className="contents @max-[480px]/composer-surface:hidden">
        {!riding ? (
          gt`Let it ride`
        ) : paused ? (
          gt({ context: "status, suggested prompts stopped sending themselves" })`Paused`
        ) : (
          <span className="text-message-action">
            {gt({ context: "status, suggested prompts are sending themselves" })`Riding`}
          </span>
        )}
        {riding && <XIcon className="size-3.5" />}
      </span>
    </SharedTooltipTrigger>
  );
}

const STOP_TITLES = {
  risky: msg("Paused: this could be hard to undo"),
  choice: msg("Paused: the agent needs something from you"),
  taste: msg("Paused: this one comes down to your taste"),
  aimless: msg("Paused: this may not move the work forward"),
  unlike: msg("Paused: this doesn't sound like you"),
  limit: msg`Paused: it sent ${{ max: LET_IT_RIDE_MAX_SENDS }} messages in a row`,
} satisfies Record<LetItRideStop, Parameters<MessageResolver>[0]>;

/** The composer stays quiet through a ride; only a pause gets a notice. */
export function letItRideBannerItem(
  { status, retry }: { readonly status: LetItRideStatus; readonly retry: () => void },
  resolve: MessageResolver,
): ComposerBannerStackItem | null {
  if (status.kind !== "stopped" && status.kind !== "failed") return null;
  const failed = status.kind === "failed";
  return {
    id: "let-it-ride",
    variant: "default",
    icon: <HandIcon className="text-warning-foreground" />,
    title: resolve(
      failed ? msg("Paused: the decision model didn't answer") : STOP_TITLES[status.stop],
    ),
    description: failed ? status.detail : undefined,
    actions: failed ? (
      <Button size="xs" variant="ghost" onClick={retry}>
        {resolve(msg("Try again"))}
      </Button>
    ) : undefined,
  };
}
