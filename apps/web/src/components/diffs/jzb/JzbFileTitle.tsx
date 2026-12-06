import type { FileDiffMetadata } from "@pierre/diffs";
import { FileIcon } from "lucide-react";

import { JZB_FILE_NAME_COLOR, JZB_TEXT_DIM } from "./jzbDiffTheme";

/* Replaces Pierre's full-path title (hidden by JZB_DIFF_UNSAFE_CSS) with the file name first and
   its folder dimmed after it. The folder renders first in the DOM and is moved with flex order so
   textContent stays the full path, which getDiffHeaderClickAction reads from [data-title]. */
export function JzbFileTitle({ fileDiff }: { readonly fileDiff: FileDiffMetadata }) {
  const path = fileDiff.name;
  const slash = path.lastIndexOf("/");
  return (
    <span
      data-title=""
      className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 align-middle leading-4"
    >
      <FileIcon aria-hidden className="order-0 size-3.5 shrink-0" style={{ color: JZB_TEXT_DIM }} />
      {slash === -1 ? null : (
        <span className="order-2 min-w-0 truncate" style={{ color: JZB_TEXT_DIM }}>
          {path.slice(0, slash + 1)}
        </span>
      )}
      <span
        className="order-1 max-w-[calc(100%-1.25rem)] shrink-0 truncate font-medium"
        style={{ color: JZB_FILE_NAME_COLOR[fileDiff.type] ?? JZB_FILE_NAME_COLOR.change }}
      >
        {path.slice(slash + 1)}
      </span>
    </span>
  );
}
