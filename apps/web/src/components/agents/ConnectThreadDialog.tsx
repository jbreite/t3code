import type { AgentLinkRef } from "@t3tools/contracts/agentGraph";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { useId, useState, type RefObject } from "react";

import { agentEnvironment } from "../../state/agents";
import { useAtomCommand } from "../../state/use-atom-command";
import { ThreadLinkPicker } from "../ThreadLinkPicker";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { reportAgentFailure } from "./reportAgentFailure";

const PAGE_URL = /^https?:\/\/\S+$/iu;

/** Connects a thread by hand to another one, or to a web page, with an optional reason. */
export function ConnectThreadDialog({
  environmentId,
  threadId,
  finalFocus,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly finalFocus: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const connect = useAtomCommand(agentEnvironment.connect, { reportFailure: false });
  const [direction, setDirection] = useState<"came-from" | "led-to">("came-from");
  const [reason, setReason] = useState("");
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState(false);

  const connectTo = async (other: AgentLinkRef) => {
    if (pending) return;
    setPending(true);
    const here: AgentLinkRef = { kind: "thread", threadId };
    const result = await connect({
      environmentId,
      input: {
        ...(direction === "came-from" ? { from: other, to: here } : { from: here, to: other }),
        reason: reason.trim() || null,
      },
    });
    setPending(false);
    if (reportAgentFailure(result, gt`Could not connect them`, m)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>
            <T>Connect this thread</T>
          </DialogTitle>
          <DialogDescription>
            <T>Say why first if you like, then pick a thread or give a page.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <ToggleGroup
            variant="segmented"
            aria-label={gt`Which way the link goes`}
            value={[direction]}
            onValueChange={(next) => {
              if (next[0] === "came-from" || next[0] === "led-to") setDirection(next[0]);
            }}
          >
            <Toggle value="came-from">
              <T>Came from</T>
            </Toggle>
            <Toggle value="led-to">
              <T>Led to</T>
            </Toggle>
          </ToggleGroup>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-reason`}>
              <T>Why (optional)</T>
            </Label>
            <Input
              id={`${id}-reason`}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <ThreadLinkPicker
            environmentId={environmentId}
            pending={pending}
            isLinked={(thread) => thread.id === threadId}
            onSelect={(otherId) => void connectTo({ kind: "thread", threadId: otherId })}
          />
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (PAGE_URL.test(url.trim())) void connectTo({ kind: "url", url: url.trim() });
            }}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Label htmlFor={`${id}-url`}>
                <T>Or a web page</T>
              </Label>
              <Input
                id={`${id}-url`}
                type="url"
                maxLength={2_000}
                placeholder="https://"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={pending || !PAGE_URL.test(url.trim())}
            >
              <T>Connect</T>
            </Button>
          </form>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
