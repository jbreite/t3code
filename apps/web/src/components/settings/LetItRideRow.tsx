import { DECISION_GATEWAY_NAMES } from "@t3tools/contracts/decisionModel";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { decisionModelEnvironment } from "../../state/decisionModel";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import { DecisionModelDialog } from "./DecisionModelDialog";
import { SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";

export function LetItRideRow() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { connectedEnvironments, environment: selected } = useSettingsScope();
  // A key belongs to one environment, so several at once show nothing to edit.
  const environment =
    selected ?? (connectedEnvironments.length === 1 ? connectedEnvironments[0] : null);
  const environmentId = environment?.environmentId ?? null;
  const [open, setOpen] = useState(false);
  const status = useEnvironmentQuery(
    environmentId === null ? null : decisionModelEnvironment.status({ environmentId, input: {} }),
  );
  const connection = status.data?.connection ?? null;
  return (
    <SettingsRow
      serverScoped
      {...setting("let-it-ride")}
      description={
        environmentId === null
          ? gt`Choose one environment to manage its decision model key.`
          : (status.error ??
            (connection === null
              ? gt`Send suggested prompts for you when a decision model says you would. Start it from a suggestion in the composer.`
              : gt`Asks Jev through ${{ gateway: DECISION_GATEWAY_NAMES[connection.gateway] }}. Start it from a suggestion in the composer.`))
      }
      control={
        <Button
          size="xs"
          variant="outline"
          disabled={environmentId === null || status.data === null}
          onClick={() => setOpen(true)}
        >
          {connection === null ? <T>Add key</T> : <T>Manage key</T>}
        </Button>
      }
    >
      {open && environmentId !== null && (
        <DecisionModelDialog
          environmentId={environmentId}
          connection={connection}
          close={() => setOpen(false)}
        />
      )}
    </SettingsRow>
  );
}
