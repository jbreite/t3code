import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import type { DecisionModelCredential } from "@t3tools/contracts/decisionModel";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerConfig from "../config.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as DecisionModel from "./DecisionModel.ts";

const accountId = "0123456789abcdef0123456789abcdef";
const credentials = {
  cloudflare: { gateway: "cloudflare", accountId, gatewayId: "decisions", apiKey: "cf-key" },
  openrouter: { gateway: "openrouter", apiKey: "or-key" },
  vercel: { gateway: "vercel", apiKey: "vc-key" },
} satisfies Record<string, DecisionModelCredential>;

function harness(reply: (url: string) => Response | Promise<Response>) {
  const sent: Array<{ url: string; key: string | undefined; model: unknown }> = [];
  const layer = DecisionModel.layerWithClient.pipe(
    Layer.provide(
      Layer.mergeAll(
        ServerSecretStore.layer.pipe(
          Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-decision-model-" })),
          Layer.provide(NodeServices.layer),
          Layer.provide(NodeCrypto.layer),
        ),
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request) =>
            Effect.promise(async () => {
              const body =
                request.body._tag === "Uint8Array"
                  ? JSON.parse(new TextDecoder().decode(request.body.body))
                  : {};
              sent.push({
                url: request.url,
                key: request.headers.authorization,
                model: body.model,
              });
              return HttpClientResponse.fromWeb(request, await reply(request.url));
            }),
          ),
        ),
      ),
    ),
  );
  return { sent, layer };
}
const answer = (answers: object) => Response.json({ answers });
const yes = () => answer({ passed: { noul: 0.9 }, ok: { noul: 0.8 } });
const enveloped = async (reply: Response) =>
  Response.json({ result: { state: "Completed", result: await reply.json() }, success: true });

describe("DecisionModel", () => {
  it.effect("sends each gateway's key only to its decision address, asking only for Jev", () => {
    const { sent, layer } = harness((url) =>
      url.startsWith("https://api.cloudflare.com/") ? enveloped(yes()) : yes(),
    );
    return Effect.gen(function* () {
      const model = yield* DecisionModel.DecisionModel;
      for (const credential of Object.values(credentials)) {
        assert.isFalse("apiKey" in ((yield* model.set({ credential })).connection ?? {}));
        assert.deepEqual(
          yield* model.decide({}, { ok: { instructions: "Is it ok?" } }),
          Option.some({ ok: 0.8 }),
        );
      }
      assert.deepEqual(
        [...new Set(sent.map(({ url, key, model }) => `${key} ${model} ${url}`))],
        [
          `Bearer cf-key typesafe/jev https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run`,
          "Bearer or-key typesafe/jev-1.16 https://openrouter.ai/api/v1/decisions",
          "Bearer vc-key typesafe-ai/jev https://ai-gateway.vercel.sh/typesafe/v1/systemone",
        ],
      );
    }).pipe(Effect.provide(layer));
  });

  it.effect("does not save a key that could not make a decision", () => {
    const { layer } = harness(() =>
      Response.json({ errors: [{ message: "Authentication error" }] }, { status: 401 }),
    );
    return Effect.gen(function* () {
      const model = yield* DecisionModel.DecisionModel;
      const error = yield* Effect.flip(model.set({ credential: credentials.cloudflare }));
      assert.strictEqual(
        error.detail,
        "Cloudflare refused the request (401): Authentication error",
      );
      assert.deepEqual(yield* model.status, { connection: null });
      assert.isTrue(Option.isNone(yield* model.decide({}, { ok: { instructions: "Is it ok?" } })));
    }).pipe(Effect.provide(layer));
  });

  it.effect("fails instead of guessing when a question goes unanswered", () => {
    let calls = 0;
    const { layer } = harness(() => (calls++ === 0 ? yes() : answer({ ok: { type: "refusal" } })));
    return Effect.gen(function* () {
      const model = yield* DecisionModel.DecisionModel;
      yield* model.set({ credential: credentials.vercel });
      const error = yield* Effect.flip(model.decide({}, { ok: { instructions: "Is it ok?" } }));
      assert.include(error.detail, "left a question unanswered");
    }).pipe(Effect.provide(layer));
  });
});
