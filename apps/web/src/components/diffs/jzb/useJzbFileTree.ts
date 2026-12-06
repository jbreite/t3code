import { Schema } from "effect";
import { useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

const NARROW_DIFF_BODY_WIDTH = 576;
const FileTreeSide = Schema.Literals(["left", "right"]);

/** The file tree beside a diff list, laid out the same in every diff view. */
export function useJzbFileTree(openStorageKey: string) {
  const [savedOpen, setSavedOpen] = useLocalStorage(openStorageKey, false, Schema.Boolean);
  const [side, setSide] = useLocalStorage("t3code.diffFileTreeSide", "left", FileTreeSide);
  // A diff narrower than this would be left a sliver beside the tree, so the tree floats over it
  // instead, starts closed and keeps its own open state; the saved preference is for wide layouts.
  const [narrow, setNarrow] = useState(false);
  const [floatingOpen, setFloatingOpen] = useState(false);
  const open = narrow ? floatingOpen : savedOpen;
  return {
    open,
    setOpen: narrow ? setFloatingOpen : setSavedOpen,
    side,
    setSide,
    /** For the element holding the diff list and the tree. */
    attachBody: (body: HTMLElement | null) => {
      if (!body) return;
      let measured = narrow;
      const measure = () => {
        const next = body.clientWidth < NARROW_DIFF_BODY_WIDTH;
        if (next === measured) return;
        measured = next;
        setNarrow(next);
        setFloatingOpen(false);
      };
      measure();
      return observeResize(body, measure);
    },
    paneClassName: cn(
      narrow && "absolute inset-y-0 z-20 max-w-[85%] shadow-lg",
      narrow && (side === "left" ? "left-0 border-e border-border/60" : "right-0"),
    ),
    /** A floating tree steps aside once a file is picked. */
    afterSelect: () => {
      if (narrow) setFloatingOpen(false);
    },
  };
}
