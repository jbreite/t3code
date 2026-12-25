import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";

/**
 * An agent's threads, the latest worked on first, then the ones only their title is known for.
 * A thread with neither is a draft nobody sent, so it has no row.
 */
export function agentThreadRows({
  environmentId,
  threadIds,
  shells,
  titles,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadIds: ReadonlyArray<ThreadId>;
  readonly shells: ReadonlyArray<EnvironmentThreadShell>;
  readonly titles: Readonly<Record<ThreadId, string>> | null;
}) {
  const wanted = new Set(threadIds);
  const live = shells
    .filter((shell) => shell.environmentId === environmentId && wanted.has(shell.id))
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .map((shell) => ({ threadId: shell.id, title: shell.title, shell }));
  const shown = new Set(live.map((row) => row.threadId));
  const rest = threadIds.flatMap((threadId) => {
    const title = titles?.[threadId];
    return title === undefined || shown.has(threadId) ? [] : [{ threadId, title, shell: null }];
  });
  return [...live, ...rest];
}
