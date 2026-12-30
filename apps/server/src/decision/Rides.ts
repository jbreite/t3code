import { CommandId, MessageId, type RunId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  LET_IT_RIDE_COUNTDOWN_SECONDS,
  LET_IT_RIDE_MAX_SENDS,
  type LetItRideControlInput,
  type LetItRideError,
  type LetItRideState,
  type LetItRideStatus,
} from "@t3tools/contracts/letItRide";
import type { OrchestrationV2Run } from "@t3tools/contracts/orchestrationV2";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { latestExecutedRun } from "@t3tools/shared/orchestrationV2ThreadError";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as LetItRide from "./LetItRide.ts";

/** Sends suggested prompts in the threads that ride, whether or not anyone has them open. */
export class Rides extends Context.Service<
  Rides,
  {
    readonly isRiding: (threadId: ThreadId) => Effect.Effect<boolean>;
    readonly setRiding: (
      threadId: ThreadId,
      riding: boolean,
    ) => Effect.Effect<void, LetItRideError>;
    readonly control: (input: LetItRideControlInput) => Effect.Effect<void, LetItRideError>;
    readonly changes: (threadId: ThreadId) => Stream.Stream<LetItRideState>;
  }
>()("t3/decision/Rides") {}

/** Marks the messages a ride sent itself, so they don't count as the person answering. */
const RIDE_MESSAGE_PREFIX = "let-it-ride:";
const BUSY_RECHECK = "15 seconds";
/** Suggestions follow a run within seconds. Subagents and some providers never send one. */
const SUGGESTION_WAIT = "5 minutes";
const WAITING: LetItRideStatus = { kind: "waiting" };

type FinishedRun = Pick<OrchestrationV2Run, "id" | "ordinal">;

interface Ride {
  /** The finished run whose suggestion this is about. */
  readonly run: FinishedRun;
  readonly suggestion: string | null;
  readonly sent: number;
  readonly status: LetItRideStatus;
}

interface State {
  readonly everywhere: boolean;
  /** Runs that ended before this stay put when they are reported again. */
  readonly since: DateTime.Utc;
  readonly exceptions: ReadonlyMap<ThreadId, boolean>;
  /** When the person started on an answer that is still unsent. */
  readonly held: ReadonlyMap<ThreadId, DateTime.Utc>;
  readonly rides: ReadonlyMap<ThreadId, Ride>;
}

const ridesIn = (state: State, threadId: ThreadId) =>
  state.exceptions.get(threadId) ?? state.everywhere;

const make = Effect.gen(function* () {
  const letItRide = yield* LetItRide.LetItRide;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const sessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
  const settings = yield* ServerSettings.ServerSettingsService;
  // One fiber per thread: the suggestion it is waiting for, judging or counting down.
  const fibers = yield* FiberMap.make<ThreadId>();

  const settingsChanges = yield* settings.subscribeChanges;
  const exceptions = yield* letItRide.exceptions;
  const state = yield* SubscriptionRef.make<State>({
    // Without the opt-outs, every thread would ride over them.
    everywhere:
      exceptions !== null &&
      (yield* settings.getSettings.pipe(
        Effect.map((current) => current.letItRide),
        Effect.orElseSucceed(() => false),
      )),
    since: yield* DateTime.now,
    exceptions: exceptions ?? new Map(),
    held: new Map(),
    rides: new Map(),
  });

  const isRiding = (threadId: ThreadId) =>
    SubscriptionRef.get(state).pipe(Effect.map((current) => ridesIn(current, threadId)));
  const rideOf = (threadId: ThreadId) =>
    SubscriptionRef.get(state).pipe(Effect.map((current) => current.rides.get(threadId)));
  const updateRide = (threadId: ThreadId, change: Partial<Ride>) =>
    SubscriptionRef.update(state, (current) => {
      const ride = current.rides.get(threadId);
      if (ride === undefined) return current;
      return { ...current, rides: new Map(current.rides).set(threadId, { ...ride, ...change }) };
    });
  const setStatus = (threadId: ThreadId, status: LetItRideStatus) =>
    updateRide(threadId, { status });

  const setHeld = (threadId: ThreadId, since: DateTime.Utc | null) =>
    SubscriptionRef.update(state, (current) => {
      const held = new Map(current.held);
      if (since === null) held.delete(threadId);
      else held.set(threadId, since);
      return { ...current, held };
    });

  /** Leaves the thread's current suggestion to the person. */
  const pause = (threadId: ThreadId) =>
    FiberMap.remove(fibers, threadId).pipe(Effect.andThen(setStatus(threadId, WAITING)));

  const latestRun = (threadId: ThreadId) =>
    threads
      .getThreadRecords(threadId, ["runs"], {
        runStatuses: ["queued", "preparing", "starting", "running", "waiting"],
        includeLatestExecutedRun: true,
      })
      .pipe(
        Effect.map(({ runs }) => ({
          run: latestExecutedRun(runs),
          queued: runs.some((run) => run.status === "queued"),
        })),
      );

  /** Whether a message can go out after this run. `over` means the thread has moved on from it. */
  const readiness = Effect.fn("Rides.readiness")(function* (threadId: ThreadId, runId: RunId) {
    const thread = yield* threads.getThreadShell(threadId);
    const { run, queued } = yield* latestRun(threadId);
    const now = yield* DateTime.now;
    const current = yield* SubscriptionRef.get(state);
    if (
      !ridesIn(current, threadId) ||
      current.held.has(threadId) ||
      thread === null ||
      thread.deletedAt !== null ||
      thread.archivedAt !== null ||
      thread.settledOverride === "settled" ||
      (thread.snoozedUntil != null && DateTime.isGreaterThan(thread.snoozedUntil, now)) ||
      queued ||
      run?.id !== runId ||
      run.status !== "completed"
    ) {
      return { kind: "over" } as const;
    }
    // Background work and open questions bring their own next turn, or end without one.
    return thread.pendingRuntimeRequest !== null ||
      (thread.runningSubagentCount ?? 0) > 0 ||
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? [])
      ? ({ kind: "busy" } as const)
      : ({ kind: "ready", thread } as const);
  });

  const send = Effect.fn("Rides.send")(function* (
    threadId: ThreadId,
    run: FinishedRun,
    suggestion: string,
  ) {
    // Ends the countdown first, so the turn this starts doesn't read as someone else's.
    yield* setStatus(threadId, WAITING);
    const ready = yield* readiness(threadId, run.id);
    if (ready.kind !== "ready") return;
    // One message per run. The command differs each time, because a refused one stays refused.
    const id = `${RIDE_MESSAGE_PREFIX}${threadId}:${run.id}`;
    const now = yield* DateTime.now;
    yield* threads.sendToThread({
      projectId: ready.thread.projectId,
      threadId,
      commandId: CommandId.make(`${id}:${DateTime.toEpochMillis(now)}`),
      messageId: MessageId.make(id),
      text: suggestion,
      attachments: [],
      mode: "auto",
      // Providers only suggest a next prompt after a person's message from a client.
      createdBy: "user",
      creationSource: "web",
    });
    const sent = (yield* rideOf(threadId))?.sent ?? 0;
    yield* updateRide(threadId, { sent: sent + 1 });
    yield* letItRide
      .record({ threadId, runId: run.id, suggestion, sentBy: "ride" })
      .pipe(Effect.ignore);
  }, Effect.uninterruptible);

  const countDown = Effect.fn("Rides.countDown")(function* (
    threadId: ThreadId,
    run: FinishedRun,
    suggestion: string,
  ) {
    while (true) {
      const { kind } = yield* readiness(threadId, run.id);
      if (kind === "over") return;
      if (kind === "ready") break;
      yield* Effect.sleep(BUSY_RECHECK);
    }
    if (((yield* rideOf(threadId))?.sent ?? 0) >= LET_IT_RIDE_MAX_SENDS) {
      return yield* setStatus(threadId, { kind: "stopped", stop: "limit" });
    }
    yield* setStatus(threadId, { kind: "asking" });
    const stop = LetItRide.letItRideStop(
      yield* letItRide.ask({ threadId, runId: run.id, suggestion }),
    );
    if (stop !== null) return yield* setStatus(threadId, { kind: "stopped", stop });
    for (let secondsLeft = LET_IT_RIDE_COUNTDOWN_SECONDS; secondsLeft > 0; secondsLeft--) {
      yield* setStatus(threadId, { kind: "counting", secondsLeft });
      yield* Effect.sleep("1 second");
    }
    yield* send(threadId, run, suggestion);
  });

  const forget = (threadId: ThreadId) =>
    SubscriptionRef.update(state, (current) => {
      const rides = new Map(current.rides);
      rides.delete(threadId);
      return { ...current, rides };
    });

  const drive = Effect.fn("Rides.drive")(function* (threadId: ThreadId, run: FinishedRun) {
    const { messages } = yield* threads.getThreadRecords(threadId, ["messages"], {
      messageRunIds: [run.id],
      messageRoles: ["user"],
    });
    // A turn can also take follow-ups, and wake-ups from background work that nobody typed.
    const typed = messages.filter(
      (message) =>
        message.createdBy === "user" &&
        message.scheduledTaskId === undefined &&
        !message.id.startsWith(RIDE_MESSAGE_PREFIX),
    );
    if (typed.length > 0) {
      yield* updateRide(threadId, { sent: 0 });
      // An answer started before one of these was sent became it, or was left for it.
      const held = (yield* SubscriptionRef.get(state)).held.get(threadId);
      if (
        held !== undefined &&
        typed.some((message) => DateTime.isLessThan(held, message.createdAt))
      ) {
        yield* setHeld(threadId, null);
      }
    }
    // It arrives after the run ends, or never when the provider has nothing to suggest.
    const suggestion = yield* sessions.subscribePromptSuggestion(threadId).pipe(
      Stream.filter((offered) => offered?.runId === run.id),
      Stream.runHead,
      Effect.timeoutOption(SUGGESTION_WAIT),
      Effect.map(Option.flatten),
    );
    const text = Option.getOrNull(suggestion)?.text;
    if (text === undefined) return yield* forget(threadId);
    yield* updateRide(threadId, { suggestion: text });
    yield* countDown(threadId, run, text);
  });

  /** Replaces whatever the thread's ride was doing. */
  const run = <E extends { readonly message: string }>(
    threadId: ThreadId,
    effect: Effect.Effect<void, E>,
  ) =>
    FiberMap.run(
      fibers,
      threadId,
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("let-it-ride.failed", { threadId, error }).pipe(
            Effect.andThen(setStatus(threadId, { kind: "failed", detail: error.message })),
          ),
        ),
      ),
    ).pipe(Effect.asVoid);

  const begin = Effect.fn("Rides.begin")(function* (
    threadId: ThreadId,
    finished: FinishedRun,
    sent: number,
  ) {
    yield* SubscriptionRef.update(state, (current) => ({
      ...current,
      rides: new Map(current.rides).set(threadId, {
        run: finished,
        suggestion: null,
        sent,
        status: WAITING,
      }),
    }));
    yield* run(threadId, drive(threadId, finished));
  });

  const leave = (threadId: ThreadId) =>
    FiberMap.remove(fibers, threadId).pipe(Effect.andThen(forget(threadId)));

  // Switching reads, saves and shows, so two switches at once must take turns.
  const switching = yield* Semaphore.make(1);

  const setRiding: Rides["Service"]["setRiding"] = Effect.fn("Rides.setRiding")(function* (
    threadId,
    riding,
  ) {
    const { everywhere } = yield* SubscriptionRef.get(state);
    if ((yield* isRiding(threadId)) === riding) return;
    // Read before the switch shows, so nothing that answers it lands before the ride exists.
    const latest = riding
      ? yield* latestRun(threadId).pipe(Effect.orElseSucceed(() => null))
      : null;
    // Only a difference is kept: ending a one-off ride must not opt the thread out of later ones.
    const exception = riding === everywhere ? null : riding;
    yield* letItRide.setException(threadId, exception);
    yield* SubscriptionRef.update(state, (current) => {
      const exceptions = new Map(current.exceptions);
      if (exception === null) exceptions.delete(threadId);
      else exceptions.set(threadId, exception);
      return { ...current, exceptions };
    });
    if (!riding) return yield* leave(threadId);
    // Switched on in a thread that already finished: its suggestion on offer goes first.
    if (latest?.run?.status === "completed") yield* begin(threadId, latest.run, 0);
  }, switching.withPermits(1));

  // Threads that finished earlier stay put: only turns that end from now on ride along.
  const setEverywhere = Effect.fn("Rides.setEverywhere")(function* (everywhere: boolean) {
    const before = yield* SubscriptionRef.get(state);
    if (before.everywhere === everywhere) return;
    const now = yield* DateTime.now;
    // Switching everything off means everything, so only opt-outs outlive a change.
    const switchedOn = [...before.exceptions].flatMap(([id, riding]) => (riding ? [id] : []));
    yield* Effect.forEach(switchedOn, (id) => letItRide.setException(id, null), {
      discard: true,
    }).pipe(Effect.ignore);
    yield* SubscriptionRef.update(state, (current) => ({
      ...current,
      everywhere,
      since: everywhere ? now : current.since,
      exceptions: new Map([...current.exceptions].filter(([, riding]) => !riding)),
    }));
    const { rides } = yield* SubscriptionRef.get(state);
    for (const threadId of rides.keys()) {
      if (!(yield* isRiding(threadId))) yield* leave(threadId);
    }
  }, switching.withPermits(1));

  const control: Rides["Service"]["control"] = Effect.fn("Rides.control")(function* ({
    threadId,
    action,
  }) {
    if (action === "start" || action === "stop") {
      return yield* setRiding(threadId, action === "start");
    }
    if (action === "release") return yield* setHeld(threadId, null);
    if (action === "hold") yield* setHeld(threadId, yield* DateTime.now);
    const ride = yield* rideOf(threadId);
    if (ride === undefined) return;
    if (action === "hold") {
      // A ride still waiting for its suggestion finds the hold by itself, or a release before it.
      return ride.status.kind === "waiting" ? undefined : yield* pause(threadId);
    }
    if (ride.suggestion === null) return;
    if (action === "send" && ride.status.kind === "counting") {
      yield* run(threadId, send(threadId, ride.run, ride.suggestion));
    } else if (action === "retry" && ride.status.kind === "failed") {
      yield* run(threadId, countDown(threadId, ride.run, ride.suggestion));
    }
  });

  const changes = (threadId: ThreadId) =>
    SubscriptionRef.changes(state).pipe(
      Stream.map((current): LetItRideState => {
        const ride = current.rides.get(threadId);
        return {
          riding: ridesIn(current, threadId),
          sent: ride?.sent ?? 0,
          status: ride?.status ?? WAITING,
        };
      }),
      Stream.changes,
    );

  yield* forkParked(
    Stream.runForEach(settingsChanges, (current) =>
      setEverywhere(exceptions !== null && current.letItRide),
    ),
  );
  yield* forkParked(
    Stream.runForEach(threads.streamReactorEvents("lifecycle"), (event) =>
      Effect.gen(function* () {
        if (event.type !== "run.created" && event.type !== "run.updated") return;
        const ride = yield* rideOf(event.threadId);
        // A finished run is reported again when its checkpoint lands.
        if (ride !== undefined && event.payload.ordinal <= ride.run.ordinal) return;
        if (event.payload.status !== "completed") {
          if (ride !== undefined && ride.status.kind !== "waiting") yield* pause(event.threadId);
        } else if (yield* isRiding(event.threadId)) {
          const { since } = yield* SubscriptionRef.get(state);
          const { completedAt } = event.payload;
          if (ride === undefined && completedAt !== null && DateTime.isLessThan(completedAt, since))
            return;
          yield* begin(event.threadId, event.payload, ride?.sent ?? 0);
        }
      }),
    ),
  );

  return Rides.of({ isRiding, setRiding, control, changes });
});

export const layer = Layer.effect(Rides, make);
