import type { FileDiffMetadata } from "@pierre/diffs";

import { resolveFileDiffPath } from "~/lib/diffRendering";

export interface JzbLineStat {
  readonly additions: number;
  readonly deletions: number;
}

/** Per-path line counts for the file tree; a server-reported stat wins over parsed hunks,
    since lazily loaded files have no hunks until opened. */
export function jzbFileTreeLineStats(
  files: ReadonlyArray<FileDiffMetadata>,
  reported: ReadonlyMap<string, JzbLineStat>,
): ReadonlyMap<string, JzbLineStat> {
  const stats = new Map<string, JzbLineStat>();
  for (const file of files) {
    const path = resolveFileDiffPath(file);
    const known = reported.get(path);
    if (known) {
      stats.set(path, { additions: known.additions, deletions: known.deletions });
      continue;
    }
    const previous = stats.get(path) ?? { additions: 0, deletions: 0 };
    let additions = previous.additions;
    let deletions = previous.deletions;
    for (const hunk of file.hunks) {
      additions += hunk.additionLines;
      deletions += hunk.deletionLines;
    }
    stats.set(path, { additions, deletions });
  }
  return stats;
}
