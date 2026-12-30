import { DECISION_GATEWAY_NAMES } from "@t3tools/contracts/decisionModel";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { decisionModelEnvironment } from "../../state/decisionModel";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import { DecisionModelDialog } from "./DecisionModelDialog";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function LetItRideRow() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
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
              ? gt`Send suggested prompts for you when a decision model says you would. Add its key to begin.`
              : gt`Send suggested prompts for you in every thread, open or not. Each thread can opt out in its composer. Asks Jev through ${{ gateway: DECISION_GATEWAY_NAMES[connection.gateway] }}.`))
      }
      settingKeys={["letItRide"]}
      control={
        <>
          <Button
            size="xs"
            variant="outline"
            disabled={environmentId === null || status.data === null}
            onClick={() => setOpen(true)}
          >
            {connection === null ? <T>Add key</T> : <T>Manage key</T>}
          </Button>
          {(connection !== null || settings.letItRide) && (
            <ScopedSwitch
              settingKeys={["letItRide"]}
              checked={settings.letItRide}
              onCheckedChange={(checked) => updateSettings({ letItRide: Boolean(checked) })}
              aria-label={gt`Let it ride in every thread`}
            />
          )}
        </>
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
