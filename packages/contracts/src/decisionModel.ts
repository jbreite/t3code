import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const DecisionGateway = Schema.Literals(["cloudflare", "openrouter", "vercel"]);
export type DecisionGateway = typeof DecisionGateway.Type;

export const DECISION_GATEWAY_NAMES = {
  cloudflare: "Cloudflare",
  openrouter: "OpenRouter",
  vercel: "Vercel",
} as const satisfies Record<DecisionGateway, string>;

/** Placed in the request path. */
export const CloudflareAccountId = Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/i));
/** Placed in a request header. */
export const CloudflareGatewayId = Schema.String.check(Schema.isPattern(/^[\w-]{1,64}$/));

const place = {
  gateway: DecisionGateway,
  /** Cloudflare only, which puts the account in its address. */
  accountId: Schema.optionalKey(CloudflareAccountId),
  /** Cloudflare only, and required there: its policies hold the spending cap and allowed models. */
  gatewayId: Schema.optionalKey(CloudflareGatewayId),
};

/** Where decisions go. The key itself never leaves the server. */
export const DecisionModelConnection = Schema.Struct(place);
export type DecisionModelConnection = typeof DecisionModelConnection.Type;

export const DecisionModelStatus = Schema.Struct({
  connection: Schema.NullOr(DecisionModelConnection),
});
export type DecisionModelStatus = typeof DecisionModelStatus.Type;

export const DecisionModelCredential = Schema.Struct({
  ...place,
  apiKey: TrimmedNonEmptyString.check(Schema.isMaxLength(4096), Schema.isPattern(/^\S+$/)),
});
export type DecisionModelCredential = typeof DecisionModelCredential.Type;

export const SetDecisionModelInput = Schema.Struct({
  /** Null removes the saved key. */
  credential: Schema.NullOr(DecisionModelCredential),
});
export type SetDecisionModelInput = typeof SetDecisionModelInput.Type;

export class DecisionModelError extends Schema.TaggedError<DecisionModelError>()(
  "DecisionModelError",
  { detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}
