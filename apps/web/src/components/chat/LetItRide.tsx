import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  LET_IT_RIDE_COUNTDOWN_SECONDS,
  LET_IT_RIDE_MAX_SENDS,
  letItRideStop,
  type LetItRideStop,
} from "@t3tools/client-runtime/state/let-it-ride";
import type { EnvironmentId, ProjectId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  LET_IT_RIDE_MAX_DECISION_CHARS,
  LET_IT_RIDE_MAX_DECISIONS,
  LetItRideDecision,
} from "@t3tools/contracts/letItRide";
import * as Schema from "effect/Schema";
import { msg, useGT } from "gt-react";
import { ArrowUpIcon, FastForwardIcon, HandIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";

import { useStableCallback } from "../../hooks/useStableCallback";
import type { MessageResolver } from "../../i18n/messages";
import { decisionModelEnvironment } from "../../state/decisionModel";
import { useEnvironmentQuery } from "../../state/query";
import { DecisionModelDialog } from "../settings/DecisionModelDialog";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

const decodeDecisions = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Array(LetItRideDecision)),
);

// Per project, so one project's messages never go out with another's.
const decisionsKey = (environmentId: EnvironmentId, projectId: ProjectId | null) =>
  `t3code:let-it-ride-decisions:v1:${environmentId}:${projectId ?? ""}`;

/** What was sent against earlier suggestions on this device, for the decision model to learn from. */
function readDecisions(storageKey: string): ReadonlyArray<LetItRideDecision> {
  try {
    return decodeDecisions(window.localStorage.getItem(storageKey) ?? "[]");
  } catch {
    return [];
  }
}

function rememberDecision(storageKey: string, decision: LetItRideDecision) {
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify([...readDecisions(storageKey), decision].slice(-LET_IT_RIDE_MAX_DECISIONS)),
    );
  } catch {
    // Storage can be full or blocked; the ride works without a record.
  }
}

interface Ride {
  /** Suggestions sent since the last message the person sent. */
  readonly sent: number;
  /** The run whose suggestion the person took over from the countdown. */
  readonly heldRunId: RunId | null;
  readonly decisions: ReadonlyArray<LetItRideDecision>;
}

// Kept in memory only: a reload ends every ride.
const useRides = create<Readonly<Record<string, Ride>>>(() => ({}));
const updateRide = (threadKey: string, change: Partial<Ride>) =>
  useRides.setState((rides) => {
    const ride = rides[threadKey];
    return ride === undefined ? rides : { [threadKey]: { ...ride, ...change } };
  });

type RideStatus =
  | { readonly kind: "waiting" | "asking" | "counting" }
  | { readonly kind: "stopped"; readonly stop: LetItRideStop }
  | { readonly kind: "failed"; readonly detail: string };

export function useLetItRide(input: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
  readonly runId: RunId | null;
  readonly suggestion: string | null;
  readonly draftHasContent: boolean;
}) {
  const [settingUp, setSettingUp] = useState(false);
  const { threadRef, projectId, runId, suggestion, draftHasContent } = input;
  const storageKey = decisionsKey(threadRef.environmentId, projectId);
  const threadKey = scopedThreadKey(threadRef);
  const ride = useRides((rides) => rides[threadKey]);
  const open =
    ride !== undefined &&
    runId !== null &&
    suggestion !== null &&
    !draftHasContent &&
    ride.heldRunId !== runId;
  const verdict = useEnvironmentQuery(
    open && ride.sent < LET_IT_RIDE_MAX_SENDS
      ? decisionModelEnvironment.letItRide({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId, runId, suggestion, decisions: ride.decisions },
        })
      : null,
  );

  // Null on servers without a decision model, which offer no ride.
  const model = useEnvironmentQuery(
    suggestion !== null || settingUp
      ? decisionModelEnvironment.status({ environmentId: threadRef.environmentId, input: {} })
      : null,
  ).data;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- typing, Tab, dictation, stash and other windows all fill the draft, and any of them takes this turn over
  useEffect(() => {
    if (draftHasContent && runId !== null) updateRide(threadKey, { heldRunId: runId });
  }, [draftHasContent, runId, threadKey]);

  const readStatus = (): RideStatus => {
    if (!open) return { kind: "waiting" };
    if (ride.sent >= LET_IT_RIDE_MAX_SENDS) return { kind: "stopped", stop: "limit" };
    if (verdict.error !== null) return { kind: "failed", detail: verdict.error };
    if (verdict.data === null) return { kind: "asking" };
    const stop = letItRideStop(verdict.data);
    return stop === null ? { kind: "counting" } : { kind: "stopped", stop };
  };

  const start = () =>
    useRides.setState({
      [threadKey]: {
        sent: 0,
        heldRunId: null,
        decisions: readDecisions(storageKey),
      } satisfies Ride,
    });

  return {
    riding: ride !== undefined,
    sent: ride?.sent ?? 0,
    status: readStatus(),
    offered: ride === undefined && model !== null,
    begin: () => (model?.connection ? start() : setSettingUp(true)),
    retry: verdict.refresh,
    setup: settingUp ? (
      <DecisionModelDialog
        environmentId={threadRef.environmentId}
        connection={model?.connection ?? null}
        onSaved={start}
        close={() => setSettingUp(false)}
      />
    ) : null,
    end: () =>
      useRides.setState(
        (rides) => Object.fromEntries(Object.entries(rides).filter(([key]) => key !== threadKey)),
        true,
      ),
    hold: () => updateRide(threadKey, { heldRunId: runId }),
    onSent: (text: string, auto: boolean) => {
      if (ride === undefined) return;
      if (suggestion !== null && text.trim() !== "") {
        rememberDecision(storageKey, {
          suggestion: suggestion.slice(0, LET_IT_RIDE_MAX_DECISION_CHARS),
          sent: text.slice(0, LET_IT_RIDE_MAX_DECISION_CHARS),
          auto,
        });
      }
      // Holding the answered run keeps its suggestion from being asked about again.
      updateRide(threadKey, {
        sent: auto ? ride.sent + 1 : 0,
        heldRunId: runId,
        decisions: readDecisions(storageKey),
      });
    },
  };
}

/** Takes the send button's place beside a suggestion in an empty composer, so nothing sends unseen. */
export function LetItRideSendButton({ onSend }: { readonly onSend: () => void }) {
  const gt = useGT();
  const [seconds, setSeconds] = useState(LET_IT_RIDE_COUNTDOWN_SECONDS);
  const send = useStableCallback(onSend);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs the countdown timer
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (seconds > 1) setSeconds(seconds - 1);
      else send();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [seconds, send]);
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={gt`Send suggested prompt now`}
          className="relative isolate flex h-9 shrink-0 cursor-pointer items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full bg-message-action ps-3.5 pe-2.5 font-medium text-message-action-foreground text-sm tabular-nums shadow-message-action/24 shadow-xs outline-none hover:bg-message-action-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:h-8"
          onPointerDown={(event) => event.preventDefault()}
          onClick={send}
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
  { status, retry }: { readonly status: RideStatus; readonly retry: () => void },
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
