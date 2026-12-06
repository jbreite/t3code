import type { ReactNode } from "react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";

import { JZB_CARD_EDGE, JZB_SURFACE } from "./diffs/jzb/jzbDiffTheme";
import { Skeleton } from "./ui/skeleton";

export type DiffPanelMode = "inline" | "sheet" | "sidebar" | "embedded";

function getDiffPanelHeaderRowClassName(mode: DiffPanelMode) {
  const shouldUseDragRegion = isElectron && mode !== "sheet" && mode !== "embedded";
  return cn(
    "@container/diff-header flex items-center justify-between gap-2",
    shouldUseDragRegion
      ? "drag-region h-[var(--workspace-topbar-height)] border-b border-border px-4 wco:pr-(--workspace-native-controls-inset)"
      : // A floating bar inset like the diff cards below it (12px), as in Linear's review toolbar.
        "mx-3 flex h-10 min-h-10 shrink-0 items-center rounded-lg border px-1.5 [--control-radius:9999px]",
  );
}

export function DiffPanelShell(props: {
  mode: DiffPanelMode;
  header: ReactNode;
  children: ReactNode;
}) {
  const shouldUseDragRegion = isElectron && props.mode !== "sheet" && props.mode !== "embedded";

  return (
    <div
      className={cn(
        "flex h-full min-w-0 flex-col bg-background",
        props.mode === "inline"
          ? "w-[42vw] min-w-[360px] max-w-[560px] shrink-0 border-l border-border"
          : "w-full",
      )}
    >
      {shouldUseDragRegion ? (
        <div className={getDiffPanelHeaderRowClassName(props.mode)}>{props.header}</div>
      ) : (
        <div
          className={getDiffPanelHeaderRowClassName(props.mode)}
          style={{ borderColor: JZB_CARD_EDGE, backgroundColor: JZB_SURFACE }}
          data-surface-subheader
        >
          {props.header}
        </div>
      )}
      {props.children}
    </div>
  );
}

/** A collapsed diff card: what a file's card looks like before its diff arrives. */
export function DiffFileCardSkeleton({
  titleWidth,
  children,
}: {
  titleWidth: "short" | "medium" | "long";
  children?: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border" style={{ borderColor: JZB_CARD_EDGE }}>
      <div className="flex h-8 items-center gap-2.5 px-3" style={{ backgroundColor: JZB_SURFACE }}>
        <Skeleton className="size-3 shrink-0" />
        <Skeleton className="size-3.5 shrink-0" />
        {titleWidth === "short" ? (
          <Skeleton shape="pill" className="h-3 w-2/5 max-w-52" />
        ) : titleWidth === "medium" ? (
          <Skeleton shape="pill" className="h-3 w-1/2 max-w-64" />
        ) : (
          <Skeleton shape="pill" className="h-3 w-3/5 max-w-72" />
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Skeleton shape="pill" className="h-3 w-5" />
          <Skeleton shape="pill" className="h-3 w-5" />
          <span className="ms-2 size-4 shrink-0 rounded-sm border border-foreground/15" />
          <Skeleton shape="pill" className="h-3 w-12" />
        </div>
      </div>
      {children === undefined ? null : (
        <div className="space-y-2 border-t px-3 py-3" style={{ borderColor: JZB_CARD_EDGE }}>
          {children}
        </div>
      )}
    </div>
  );
}

function DiffCodeLineSkeleton({ width }: { width: "short" | "medium" | "long" }) {
  return (
    <div className="flex items-center gap-3">
      <Skeleton shape="pill" className="h-2.5 w-5 shrink-0" />
      <Skeleton
        shape="pill"
        className={
          width === "short" ? "h-2.5 w-3/5" : width === "medium" ? "h-2.5 w-2/3" : "h-2.5 w-4/5"
        }
      />
    </div>
  );
}

export function DiffPanelLoadingState(props: { label: string }) {
  return (
    <div
      className="min-h-0 flex-1 space-y-3 overflow-hidden bg-background px-3"
      role="status"
      aria-live="polite"
      aria-label={props.label}
    >
      <DiffFileCardSkeleton titleWidth="medium">
        <DiffCodeLineSkeleton width="medium" />
        <DiffCodeLineSkeleton width="long" />
        <DiffCodeLineSkeleton width="short" />
      </DiffFileCardSkeleton>
      <DiffFileCardSkeleton titleWidth="short" />
      <DiffFileCardSkeleton titleWidth="long" />
      <span className="sr-only">{props.label}</span>
    </div>
  );
}
