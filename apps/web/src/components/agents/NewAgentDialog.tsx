import type { AgentId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { agentEnvironment } from "../../state/agents";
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
import { reportAgentFailure } from "./reportAgentFailure";

/** Mount while open: each opening starts blank. */
export function NewAgentDialog({
  environmentId,
  onClose,
  onCreated,
}: {
  readonly environmentId: EnvironmentId;
  readonly onClose: () => void;
  readonly onCreated: (agentId: AgentId) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const save = useAtomCommand(agentEnvironment.save, { reportFailure: false });
  const [name, setName] = useState("");
  const [owns, setOwns] = useState("");
  const [saving, setSaving] = useState(false);

  const create = async () => {
    if (saving || name.trim() === "") return;
    setSaving(true);
    const result = await save({
      environmentId,
      input: { name: name.trim(), owns: owns.trim(), rules: "" },
    });
    setSaving(false);
    if (reportAgentFailure(result, gt`Could not make the agent`, m)) onCreated(result.value.id);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-md">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>New agent</T>
            </DialogTitle>
            <DialogDescription>
              <T>An agent looks after one thing. Its threads and rules live on its page.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-name`}>
                <T>Name</T>
              </Label>
              <Input
                id={`${id}-name`}
                autoFocus
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-owns`}>
                <T>What it looks after</T>
              </Label>
              <Input
                id={`${id}-owns`}
                maxLength={300}
                value={owns}
                onChange={(event) => setOwns(event.target.value)}
              />
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={saving || name.trim() === ""}>
              <T>Make agent</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
