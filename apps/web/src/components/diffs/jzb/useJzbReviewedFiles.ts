import type { FileDiffMetadata } from "@pierre/diffs";
import { Schema } from "effect";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { buildFileDiffContentVersion, resolveFileDiffPath } from "~/lib/diffRendering";

const ReviewedKeys = Schema.Array(Schema.String);
const NO_KEYS: ReadonlyArray<string> = [];
// The oldest marks drop first, so the list stays bounded however many diffs get reviewed.
const MAX_REVIEWED_KEYS = 2000;
const CONTENT_MARK = "\u0000#";

interface LineStat {
  readonly additions: number;
  readonly deletions: number;
}

interface ReviewMarks {
  readonly keys: ReadonlySet<string>;
  readonly pathsWithContentMark: ReadonlySet<string>;
}

/* A mark names one exact change, so editing a reviewed file clears it. Blob ids survive the
   hide-whitespace option. A deferred file that has not loaded is only known by its line counts. */
function contentKey(fileDiff: FileDiffMetadata): string | null {
  if (fileDiff.cacheKey?.endsWith(":pending")) return null;
  const ids =
    fileDiff.prevObjectId || fileDiff.newObjectId
      ? `${fileDiff.prevObjectId ?? ""}..${fileDiff.newObjectId ?? ""}`
      : `v${buildFileDiffContentVersion(fileDiff)}`;
  return `${resolveFileDiffPath(fileDiff)}${CONTENT_MARK}${ids}`;
}

function statKey(path: string, stat: LineStat): string {
  return `${path}\u0000+${stat.additions}-${stat.deletions}`;
}

function isJzbFileReviewed(
  marks: ReviewMarks,
  fileDiff: FileDiffMetadata,
  stat: LineStat | undefined,
): boolean {
  const path = resolveFileDiffPath(fileDiff);
  const content = contentKey(fileDiff);
  // Line counts only stand in until the file's content has been seen and marked.
  if (content !== null && (stat === undefined || marks.pathsWithContentMark.has(path))) {
    return marks.keys.has(content);
  }
  return stat !== undefined && marks.keys.has(statKey(path, stat));
}

export function jzbReviewedPaths(
  marks: ReviewMarks | null,
  files: ReadonlyArray<FileDiffMetadata>,
  stats: ReadonlyMap<string, LineStat>,
): ReadonlySet<string> {
  const paths = new Set<string>();
  if (marks === null) return paths;
  for (const fileDiff of files) {
    const path = resolveFileDiffPath(fileDiff);
    if (isJzbFileReviewed(marks, fileDiff, stats.get(path))) paths.add(path);
  }
  return paths;
}

/** Per-repository "Reviewed" marks for the Diff pane, kept in this browser. */
export function useJzbReviewedFiles(environmentId: string | null, cwd: string | null) {
  const enabled = environmentId !== null && cwd !== null;
  const [stored, setStored] = useLocalStorage(
    enabled ? `t3code.diffReviewed:${environmentId}:${cwd}` : "t3code.diffReviewed:none",
    NO_KEYS,
    ReviewedKeys,
  );
  const setReviewed = (fileDiff: FileDiffMetadata, reviewed: boolean, stat?: LineStat) => {
    if (!enabled) return;
    const path = resolveFileDiffPath(fileDiff);
    const prefix = `${path}\u0000`;
    const content = contentKey(fileDiff);
    setStored((current) => {
      const others = current.filter((key) => !key.startsWith(prefix));
      if (!reviewed) return others;
      const added = [
        ...(content === null ? [] : [content]),
        ...(stat === undefined ? [] : [statKey(path, stat)]),
      ];
      return [...others, ...added].slice(-MAX_REVIEWED_KEYS);
    });
  };
  const marks: ReviewMarks | null = enabled
    ? {
        keys: new Set(stored),
        pathsWithContentMark: new Set(
          stored.flatMap((key) => {
            const at = key.indexOf(CONTENT_MARK);
            return at === -1 ? [] : [key.slice(0, at)];
          }),
        ),
      }
    : null;
  return { marks, setReviewed };
}
