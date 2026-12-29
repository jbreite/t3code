import {
  DECISION_GATEWAY_NAMES,
  DecisionModelCredential,
  DecisionModelError,
  type DecisionGateway,
  type DecisionModelStatus,
  type SetDecisionModelInput,
} from "@t3tools/contracts/decisionModel";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";

/** One yes-or-no question. The criteria say what counts as each answer where that isn't obvious. */
export interface DecisionQuestion {
  readonly instructions: string;
  readonly criteria?: { readonly true: string; readonly false: string };
}

/**
 * The only thing that may use the decision key. It is stored apart from every provider and text
 * generator key, and callers choose neither the address nor the model, so it can't pay for
 * ordinary inference.
 */
export class DecisionModel extends Context.Service<
  DecisionModel,
  {
    readonly status: Effect.Effect<DecisionModelStatus, DecisionModelError>;
    /** Saves a key only once it has answered a decision. */
    readonly set: (
      input: SetDecisionModelInput,
    ) => Effect.Effect<DecisionModelStatus, DecisionModelError>;
    /** The probability that each yes-or-no question about `state` is true; none without a key. */
    readonly decide: <Name extends string>(
      state: Readonly<Record<string, unknown>>,
      questions: Readonly<Record<Name, DecisionQuestion>>,
    ) => Effect.Effect<Option.Option<Readonly<Record<Name, number>>>, DecisionModelError>;
  }
>()("t3/decision/DecisionModel") {}

const SECRET_NAME = "decision-model";
const TIMEOUT = "20 seconds";
const MAX_REASON_CHARS = 300;

type Body = {
  readonly state: Readonly<Record<string, unknown>>;
  readonly questions: Readonly<Record<string, DecisionQuestion & { readonly type: "noul" }>>;
};
/** Every address and model this key can reach. */
const REQUESTS: Record<
  DecisionGateway,
  (credential: DecisionModelCredential, body: Body) => HttpClientRequest.HttpClientRequest
> = {
  cloudflare: ({ accountId, gatewayId }, body) =>
    HttpClientRequest.post(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run`,
    ).pipe(
      // Its gateways keep request bodies in their logs unless told not to.
      HttpClientRequest.setHeader("cf-aig-collect-log-payload", "false"),
      HttpClientRequest.setHeader("cf-aig-gateway-id", gatewayId ?? ""),
      HttpClientRequest.bodyJsonUnsafe({ model: "typesafe/jev", input: body }),
    ),
  openrouter: (_credential, body) =>
    HttpClientRequest.post("https://openrouter.ai/api/v1/decisions").pipe(
      HttpClientRequest.bodyJsonUnsafe({
        model: "typesafe/jev-1.16",
        ...body,
        provider: { data_collection: "deny" },
      }),
    ),
  vercel: (_credential, body) =>
    HttpClientRequest.post("https://ai-gateway.vercel.sh/typesafe/v1/systemone").pipe(
      HttpClientRequest.bodyJsonUnsafe({ model: "typesafe-ai/jev", ...body }),
    ),
};

const Answers = Schema.Struct({
  answers: Schema.Record(
    Schema.String,
    Schema.Struct({
      noul: Schema.optional(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
    }),
  ),
});
// Cloudflare nests the model's reply in its own envelope and the job's, though its docs show neither.
const decodeAnswers = Schema.decodeUnknownOption(
  Schema.Union([
    Answers,
    Schema.Struct({ result: Schema.Struct({ result: Answers }) }).pipe(
      Schema.decodeTo(Answers, {
        decode: SchemaGetter.transform(({ result }) => result.result),
        encode: SchemaGetter.transform((result) => ({ result: { result } })),
      }),
    ),
  ]),
);
const Reason = Schema.Struct({ message: Schema.String });
const decodeFailure = Schema.decodeUnknownOption(
  Schema.Union([
    Schema.Struct({ error: Reason }),
    Schema.Struct({ errors: Schema.NonEmptyArray(Reason) }),
    Reason,
  ]),
);
const failureReason = (body: unknown) =>
  Option.match(decodeFailure(body), {
    onNone: () => "",
    onSome: (failure) =>
      "error" in failure
        ? failure.error.message
        : "errors" in failure
          ? failure.errors[0].message
          : failure.message,
  }).slice(0, MAX_REASON_CHARS);

const Stored = Schema.fromJsonString(DecisionModelCredential);
const decodeStored = Schema.decodeUnknownEffect(Stored);
const encodeStored = Schema.encodeEffect(Stored);

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;

  const saved = secrets.get(SECRET_NAME).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (bytes) => decodeStored(new TextDecoder().decode(bytes)).pipe(Effect.asSome),
      }),
    ),
    Effect.tapError((cause) => Effect.logWarning("decision-model.key-unreadable", { cause })),
    Effect.mapError(() => new DecisionModelError({ detail: "Couldn't read the decision key." })),
  );

  const request = Effect.fn("DecisionModel.request")(function* <Name extends string>(
    credential: DecisionModelCredential,
    state: Readonly<Record<string, unknown>>,
    questions: Readonly<Record<Name, DecisionQuestion>>,
  ) {
    const name = DECISION_GATEWAY_NAMES[credential.gateway];
    const names = Object.keys(questions) as Name[];
    const response = yield* http
      .execute(
        REQUESTS[credential.gateway](credential, {
          state,
          questions: Object.fromEntries(
            names.map((id) => [id, { type: "noul" as const, ...questions[id] }]),
          ),
        }).pipe(HttpClientRequest.bearerToken(credential.apiKey)),
      )
      .pipe(
        // A redirect could carry the key to another origin.
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.tapError((cause) =>
          Effect.logWarning("decision-model.unreachable", { gateway: credential.gateway, cause }),
        ),
        Effect.mapError(() => new DecisionModelError({ detail: `Couldn't reach ${name}.` })),
      );
    const body = yield* response.json.pipe(Effect.orElseSucceed((): unknown => undefined));
    if (response.status < 200 || response.status >= 300) {
      const reason = failureReason(body);
      return yield* new DecisionModelError({
        detail: `${name} refused the request (${response.status})${reason === "" ? "." : `: ${reason}`}`,
      });
    }
    const decoded = decodeAnswers(body);
    if (Option.isNone(decoded)) {
      return yield* new DecisionModelError({
        detail: `${name} returned a reply T3 Code couldn't read.`,
      });
    }
    const { answers } = decoded.value;
    const probabilities = names.map((id) => [id, answers[id]?.noul] as const);
    // The model can decline a question, which must not read as a low probability.
    if (probabilities.some(([, probability]) => probability === undefined)) {
      return yield* new DecisionModelError({
        detail: `The decision model on ${name} left a question unanswered.`,
      });
    }
    return Object.fromEntries(probabilities) as Record<Name, number>;
  });
  const ask = <Name extends string>(
    credential: DecisionModelCredential,
    state: Readonly<Record<string, unknown>>,
    questions: Readonly<Record<Name, DecisionQuestion>>,
  ) =>
    request(credential, state, questions).pipe(
      Effect.timeoutOrElse({
        duration: TIMEOUT,
        orElse: () =>
          Effect.fail(
            new DecisionModelError({
              detail: `${DECISION_GATEWAY_NAMES[credential.gateway]} took too long to respond.`,
            }),
          ),
      }),
    );

  const set = Effect.fn("DecisionModel.set")(function* ({ credential }: SetDecisionModelInput) {
    const failed = () => new DecisionModelError({ detail: "Couldn't save the decision key." });
    if (credential === null) {
      yield* secrets.remove(SECRET_NAME).pipe(Effect.mapError(failed));
      return { connection: null };
    }
    if (
      credential.gateway === "cloudflare" &&
      (credential.accountId === undefined || credential.gatewayId === undefined)
    ) {
      return yield* new DecisionModelError({
        detail: "Cloudflare needs an account ID and an AI Gateway name.",
      });
    }
    yield* ask(
      credential,
      { message: "The build passed." },
      { passed: { instructions: "Did the build pass?" } },
    );
    yield* encodeStored(credential).pipe(
      Effect.flatMap((json) => secrets.set(SECRET_NAME, new TextEncoder().encode(json))),
      Effect.mapError(failed),
    );
    const { apiKey: _, ...connection } = credential;
    return { connection };
  });

  return DecisionModel.of({
    status: saved.pipe(
      Effect.map(
        Option.match({
          onNone: () => ({ connection: null }),
          onSome: ({ apiKey: _, ...connection }) => ({ connection }),
        }),
      ),
    ),
    set,
    decide: Effect.fn("DecisionModel.decide")(function* (state, questions) {
      const credential = yield* saved;
      if (Option.isNone(credential)) return Option.none();
      return Option.some(yield* ask(credential.value, state, questions));
    }),
  });
});

export const layerWithClient = Layer.effect(DecisionModel, make);

export const layer = layerWithClient.pipe(Layer.provide(FetchHttpClient.layer));
