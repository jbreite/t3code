import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { agentThreadRows } from "./agentThreadRows";

const here = EnvironmentId.make("here");
const id = (name: string) => ThreadId.make(name);
const shell = (name: string, updatedAt: string, environmentId = here) =>
  ({ id: id(name), environmentId, title: name, updatedAt }) as EnvironmentThreadShell;

it("lists the latest first, then titled threads the shells leave out, and never an unsent draft", () => {
  const rows = agentThreadRows({
    environmentId: here,
    threadIds: [id("archived"), id("older"), id("newer"), id("unsent")],
    shells: [
      shell("older", "2026-01-01T00:00:00.000Z"),
      shell("newer", "2026-01-02T00:00:00.000Z"),
      shell("another agent's", "2026-01-03T00:00:00.000Z"),
      shell("older", "2026-01-04T00:00:00.000Z", EnvironmentId.make("elsewhere")),
    ],
    titles: { [id("archived")]: "archived", [id("older")]: "older" },
  });
  expect(rows.map((row) => row.title)).toEqual(["newer", "older", "archived"]);
});
