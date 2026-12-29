import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  DECISION_GATEWAY_NAMES,
  DecisionGateway,
  type DecisionModelConnection,
  DecisionModelCredential,
  DecisionModelError,
} from "@t3tools/contracts/decisionModel";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT, Var } from "gt-react";
import { useId, useState } from "react";

import { decisionModelEnvironment } from "../../state/decisionModel";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SecretInput } from "./SecretInput";

const readCredential = Schema.decodeUnknownOption(DecisionModelCredential);
const isDecisionModelError = Schema.is(DecisionModelError);

/** Saves the one key that may ask the decision model, and nothing else. */
export function DecisionModelDialog({
  environmentId,
  connection,
  onSaved,
  close,
}: {
  readonly environmentId: EnvironmentId;
  readonly connection: DecisionModelConnection | null;
  readonly onSaved?: () => void;
  readonly close: () => void;
}) {
  const gt = useGT();
  const id = useId();
  const canEdit = useAtomValue(decisionModelEnvironment.set.permissionAtom(environmentId));
  const save = useAtomCommand(decisionModelEnvironment.set, {
    label: "save decision model key",
    reportFailure: false,
  });
  const [gateway, setGateway] = useState<DecisionGateway>(connection?.gateway ?? "cloudflare");
  const [accountId, setAccountId] = useState(connection?.accountId ?? "");
  const [gatewayId, setGatewayId] = useState(connection?.gatewayId ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cloudflare = gateway === "cloudflare";
  const credential = Option.getOrNull(
    readCredential({
      gateway,
      apiKey: apiKey.trim(),
      ...(cloudflare && { accountId: accountId.trim(), gatewayId: gatewayId.trim() }),
    }),
  );

  const submit = async (next: DecisionModelCredential | null) => {
    setBusy(true);
    setError(null);
    const result = await save({ environmentId, input: { credential: next } });
    setBusy(false);
    if (result._tag === "Success") {
      close();
      if (next !== null) onSaved?.();
      return;
    }
    const failure = squashAtomCommandFailure(result);
    setError(isDecisionModelError(failure) ? failure.detail : gt`The request failed.`);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            <T>Decision model key</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Used only to ask Jev, a decision model, whether a suggested prompt can send itself. T3
              Code never uses this key for anything else.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={id}
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (credential !== null && canEdit && !busy) void submit(credential);
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor={`${id}-gateway`}>
                <T>Gateway</T>
              </Label>
              <Select
                value={gateway}
                disabled={busy}
                onValueChange={(next) => {
                  if (!next) return;
                  // A key typed for one company must not be sent to another.
                  setApiKey("");
                  setError(null);
                  setGateway(next);
                }}
              >
                <SelectTrigger id={`${id}-gateway`}>
                  <SelectValue>{DECISION_GATEWAY_NAMES[gateway]}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {DecisionGateway.literals.map((option) => (
                    <SelectItem key={option} value={option}>
                      {DECISION_GATEWAY_NAMES[option]}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            {cloudflare && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor={`${id}-account`}>
                    <T>Account ID</T>
                  </Label>
                  <Input
                    id={`${id}-account`}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={32}
                    value={accountId}
                    disabled={busy}
                    onChange={(event) => setAccountId(event.target.value)}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`${id}-gateway-id`}>
                    <T>AI Gateway name</T>
                  </Label>
                  <Input
                    id={`${id}-gateway-id`}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={64}
                    value={gatewayId}
                    disabled={busy}
                    onChange={(event) => setGatewayId(event.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    <T>
                      Its policies can cap monthly spending and block every model except
                      typesafe/jev.
                    </T>
                  </p>
                </div>
              </>
            )}
            <div className="grid gap-2">
              <Label htmlFor={`${id}-key`}>{cloudflare ? gt`API token` : gt`API key`}</Label>
              <SecretInput
                id={`${id}-key`}
                configured={connection?.gateway === gateway}
                maxLength={4096}
                value={apiKey}
                disabled={busy}
                onChange={(event) => setApiKey(event.target.value)}
              />
              {cloudflare && (
                <p className="text-muted-foreground text-xs">
                  <T>
                    Use “Create token for this gateway” in that gateway's settings. A broader token
                    can spend outside its cap.
                  </T>
                </p>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              <T>
                Each decision sends the agent's last message and your recent replies in the same
                project to <Var>{DECISION_GATEWAY_NAMES[gateway]}</Var> and TypeSafe, which makes
                Jev.
              </T>
            </p>
            {!canEdit && (
              <p className="text-sm">
                <T>You don't have permission to change this environment's settings.</T>
              </p>
            )}
            {error !== null && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
          {connection !== null && (
            <div className="sm:mr-auto">
              <Button
                size="sm"
                variant="ghost-destructive"
                disabled={busy || !canEdit}
                onClick={() => void submit(null)}
              >
                <T>Remove key</T>
              </Button>
            </div>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={close}>
            <T>Cancel</T>
          </Button>
          <Button
            type="submit"
            form={id}
            size="sm"
            disabled={busy || !canEdit || credential === null}
          >
            {busy ? gt`Checking…` : gt`Check and save`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
