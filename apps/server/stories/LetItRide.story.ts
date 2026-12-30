import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LetItRideControlInput, LetItRideState } from "@t3tools/contracts/letItRide";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerSecretStore from "../src/auth/ServerSecretStore.ts";
import * as ServerConfig from "../src/config.ts";
import * as DecisionModel from "../src/decision/DecisionModel.ts";
import * as LetItRide from "../src/decision/LetItRide.ts";
import * as Rides from "../src/decision/Rides.ts";
import * as ServerSettings from "../src/serverSettings.ts";
import { Provider, Story, Thread } from "../testkit/story/Story.ts";

const decodeBody = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ questions: Schema.Record(Schema.String, Schema.Unknown) })),
);
const YES = new Set(["advances", "lands", "wouldSend"]);

/** A story whose server rides, with a decision model that says yes to everything but `doubts`. */
function setUp(options: { readonly name: string; readonly everywhere?: boolean }) {
  const doubts = new Set<string>();
  const gateway = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        const bytes = request.body._tag === "Uint8Array" ? request.body.body : new Uint8Array();
        const body = decodeBody(new TextDecoder().decode(bytes));
        if (doubts.has("down")) return HttpClientResponse.fromWeb(request, Response.error());
        const answers = Object.fromEntries(
          Object.keys(body.questions).map((name) => [
            name,
            { noul: YES.has(name) !== doubts.has(name) ? 1 : 0 },
          ]),
        );
        return HttpClientResponse.fromWeb(request, Response.json({ answers }));
      }),
    ),
  );
  const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-rides-" });
  const layerRides = Rides.layer.pipe(
    Layer.provide(LetItRide.layer),
    Layer.provideMerge(DecisionModel.layerWithClient.pipe(Layer.provide(gateway))),
    Layer.provide(ServerSecretStore.layer),
    Layer.provideMerge(ServerSettings.layerTest({ letItRide: options.everywhere ?? false })),
    Layer.provide(layerConfig),
    Layer.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
  );
  let services: Context.Context<Rides.Rides | ServerSettings.ServerSettingsService>;
  const story = Story.make({
    name: options.name,
    attach: Effect.fnUntraced(function* (runtime) {
      const built = yield* Layer.build(layerRides).pipe(Effect.provide(runtime));
      yield* Context.get(built, DecisionModel.DecisionModel).set({
        credential: { gateway: "vercel", apiKey: "vc-key" },
      });
      services = built;
    }, Effect.orDie),
  });
  const rides = <A, E>(use: (rides: Rides.Rides["Service"]) => Effect.Effect<A, E>) =>
    Effect.suspend(() => use(Context.get(services, Rides.Rides))).pipe(Effect.orDie);
  return {
    story,
    doubts,
    control: (threadId: ThreadId, action: LetItRideControlInput["action"]) =>
      Story.act(
        action,
        rides((ride) => ride.control({ threadId, action })),
      ),
    everywhere: (letItRide: boolean) =>
      Story.act(
        `everywhere ${letItRide ? "on" : "off"}`,
        Effect.suspend(() =>
          Context.get(services, ServerSettings.ServerSettingsService).updateSettings({ letItRide }),
        ).pipe(Effect.orDie, Effect.asVoid),
      ),
    shows: (threadId: ThreadId, expected: LetItRideState) =>
      Story.act(
        "shows",
        rides((ride) =>
          ride.changes(threadId).pipe(
            Stream.runHead,
            Effect.flatMap(Effect.fromOption),
            Effect.map((actual) => assert.deepEqual(actual, expected)),
          ),
        ),
      ),
  };
}

const answers = (threadId: ThreadId, suggestion: string) => [
  Story.emit(Provider.assistantMessage(threadId, "Done. Should I commit?")),
  Story.emit(Provider.turnCompleted(threadId)),
  Story.emit(Provider.promptSuggestion(threadId, suggestion)),
];
const countsDown = Array.from({ length: 5 }, () => Story.advance("1 second"));

describe("Spec: Let it ride", () => {
  it.effect("sends suggestions in every thread but the ones that opted out, ten in a row", () => {
    const { story, control, shows } = setUp({ name: "ride-everywhere", everywhere: true });
    const rides = Thread.ref("rides");
    const opted = Thread.ref("opted-out");
    return story(
      control(opted, "stop"),
      Story.runningTurn(opted, "build it"),
      ...answers(opted, "Commit it"),
      Story.runningTurn(rides, "build it"),
      ...answers(rides, "Reply 1"),
      ...countsDown.slice(1),
      shows(rides, { riding: true, sent: 0, status: { kind: "counting", secondsLeft: 1 } }),
      Story.runs(rides, ["completed"]),
      Story.advance("1 second"),
      ...Array.from({ length: 10 }, (_, index) => [
        Story.turnStarts(rides, `Reply ${index + 1}`),
        ...answers(rides, `Reply ${index + 2}`),
        ...(index < 9 ? countsDown : []),
      ]).flat(2),
      ...countsDown,
      shows(rides, { riding: true, sent: 10, status: { kind: "stopped", stop: "limit" } }),
      Story.runs(opted, ["completed"]),
      shows(opted, { riding: false, sent: 0, status: { kind: "waiting" } }),

      // A typed message starts the count again.
      Story.when(Thread.send(rides, "typed")),
      Story.turnStarts(rides, "typed"),
      ...answers(rides, "Reply 12"),
      shows(rides, { riding: true, sent: 0, status: { kind: "counting", secondsLeft: 5 } }),
    );
  });

  it.effect("leaves the suggestion to the person who starts typing, or whom it needs", () => {
    const { story, control, doubts, shows } = setUp({ name: "ride-handover" });
    const thread = Thread.ref("handover");
    return story(
      Story.runningTurn(thread, "build it"),
      ...answers(thread, "Commit it"),
      ...countsDown,
      Story.runs(thread, ["completed"]),

      // Switched on after the turn ended, the suggestion on offer counts down.
      control(thread, "start"),
      Story.advance("2 seconds"),
      shows(thread, { riding: true, sent: 0, status: { kind: "counting", secondsLeft: 3 } }),
      control(thread, "hold"),
      ...countsDown,
      shows(thread, { riding: true, sent: 0, status: { kind: "waiting" } }),
      Story.runs(thread, ["completed"]),

      Story.when(Thread.send(thread, "typed")),
      Story.turnStarts(thread, "typed"),
      Story.act(
        "doubts",
        Effect.sync(() => void doubts.add("merging")),
      ),
      ...answers(thread, "Merge it"),
      ...countsDown,
      shows(thread, { riding: true, sent: 0, status: { kind: "stopped", stop: "risky" } }),
      Story.runs(thread, ["completed", "completed"]),
    );
  });

  it.effect("waits for an answer started while the agent still worked", () => {
    const { story, control, shows } = setUp({ name: "ride-draft", everywhere: true });
    const thread = Thread.ref("draft");
    const waiting = { riding: true, sent: 0, status: { kind: "waiting" } } as const;
    return story(
      Story.runningTurn(thread, "build it"),
      Story.advance("1 second"),
      control(thread, "hold"),
      ...answers(thread, "Commit it"),
      ...countsDown,
      shows(thread, waiting),
      Story.runs(thread, ["completed"]),

      // Sending ends the hold, wherever it was sent from.
      Story.advance("1 second"),
      Story.when(Thread.send(thread, "typed")),
      Story.turnStarts(thread, "typed"),
      ...answers(thread, "Push it"),
      ...countsDown,
      Story.turnStarts(thread, "Push it"),

      // A follow-up into the running turn ends it as well, and starts the count again.
      control(thread, "hold"),
      Story.advance("1 second"),
      Story.when(Thread.steer(thread, "and this")),
      Story.call(Provider.steerTurn, { threadId: thread, text: "and this" }),
      Story.succeed(Provider.steerTurn),
      ...answers(thread, "Tag it"),
      shows(thread, { riding: true, sent: 0, status: { kind: "counting", secondsLeft: 5 } }),
      ...countsDown,
      Story.turnStarts(thread, "Tag it"),

      // So does clearing the draft.
      control(thread, "hold"),
      control(thread, "release"),
      ...answers(thread, "Ship it"),
      ...countsDown,
      Story.turnStarts(thread, "Ship it"),
    );
  });

  it.effect("sends after a failed answer is tried again", () => {
    const { story, control, doubts } = setUp({ name: "ride-retry", everywhere: true });
    const thread = Thread.ref("retry");
    const gateway = (up: boolean) =>
      Story.act(
        `gateway ${up ? "up" : "down"}`,
        Effect.sync(() => void (up ? doubts.delete("down") : doubts.add("down"))),
      );
    return story(
      Story.runningTurn(thread, "build it"),
      gateway(false),
      ...answers(thread, "Commit it"),
      ...countsDown,
      Story.runs(thread, ["completed"]),
      gateway(true),
      control(thread, "retry"),
      ...countsDown,
      Story.turnStarts(thread, "Commit it"),
    );
  });

  it.effect("sends at once when told to, and never after the thread was put away", () => {
    const { story, control } = setUp({ name: "ride-send-now", everywhere: true });
    const thread = Thread.ref("send-now");
    return story(
      Story.runningTurn(thread, "build it"),
      ...answers(thread, "Commit it"),
      control(thread, "send"),
      Story.turnStarts(thread, "Commit it"),
      ...answers(thread, "Push it"),
      Story.when(Thread.settle(thread)),
      Story.call(Provider.unloadThread),
      Story.succeed(Provider.unloadThread),
      ...countsDown,
      Story.runs(thread, ["completed", "completed"]),
    );
  });

  it.effect("ends every ride when switched off, and leaves finished threads be when on", () => {
    const { story, control, everywhere, shows } = setUp({ name: "ride-switch" });
    const thread = Thread.ref("switch");
    const waiting = { sent: 0, status: { kind: "waiting" } } as const;
    return story(
      control(thread, "start"),
      everywhere(true),
      Story.runningTurn(thread, "build it"),
      ...answers(thread, "Commit it"),
      Story.advance("2 seconds"),
      everywhere(false),
      ...countsDown,
      shows(thread, { riding: false, ...waiting }),
      everywhere(true),
      ...countsDown,
      shows(thread, { riding: true, ...waiting }),
      control(thread, "stop"),
      everywhere(false),
      everywhere(true),
      shows(thread, { riding: false, ...waiting }),
      Story.runs(thread, ["completed"]),
    );
  });
});
