import type { ScopedThreadRef } from "@t3tools/contracts";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { T, useGT, select } from "gt-react";
import { ArrowLeftIcon, ChevronRightIcon, ExternalLinkIcon } from "lucide-react";
import type { MouseEvent as ReactMouseEvent } from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { openOnHostLabel, showPullRequestLinkContextMenu } from "./pullRequestLinkContextMenu";

import { changeRequestTermKind } from "./changeRequestTerm";

interface CrumbsPullRequest {
  readonly url: string;
  readonly provider: string;
  readonly number: number;
  readonly repository: string;
  readonly title: string;
}

const openNumberContextMenu = (event: ReactMouseEvent, detail: CrumbsPullRequest): void => {
  event.preventDefault();
  event.stopPropagation();
  void showPullRequestLinkContextMenu({
    url: detail.url,
    openLabel: openOnHostLabel(sourceControlClients.get(detail.provider)),
    position: { x: event.clientX, y: event.clientY },
    source: contextMenuSourceOf(event),
  });
};

function BackButton({ onBack }: { onBack: () => void }) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-micro"
          variant="ghost-muted"
          onClick={onBack}
          className="-ml-1.5"
          aria-label={gt`Back to this thread's pull requests`}
        >
          <ArrowLeftIcon aria-hidden className="size-3.5" />
        </Button>
      }
      label={
        <>
          <T>Back to pull requests</T>
        </>
      }
    />
  );
}

function NumberLink({
  detail,
  threadRef,
  toneClassName,
  openOnHostText,
}: {
  detail: CrumbsPullRequest;
  threadRef: ScopedThreadRef | null;
  toneClassName: string;
  openOnHostText: string;
}) {
  const gt = useGT();
  const openLink = useOpenLink(threadRef);
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          onClick={(event) => void openLink(detail.url, { event }).catch(console.error)}
          onAuxClick={(event) => {
            if (event.button === 1) void openLink(detail.url, { event }).catch(console.error);
          }}
          onContextMenu={(event) => openNumberContextMenu(event, detail)}
          className={cn(
            "inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium underline-offset-2 hover:underline",
            toneClassName,
          )}
          aria-label={gt`Open ${select(
            {
              term: changeRequestTermKind(sourceControlClients.get(detail.provider).changeRequest),
            },
            {
              mr: "merge request",
              cr: "change request",
              other: "pull request",
            },
          )} #${{ number: detail.number }} on host`}
        >
          #{detail.number}
          <ExternalLinkIcon aria-hidden className="size-2.5" />
        </button>
      }
      label={openOnHostText}
    />
  );
}

/** The pull request's place and name, one fixed row above its tabs. */
export function PullRequestDetailCrumbs({
  detail,
  threadRef,
  toneClassName,
  repositoryUrl,
  openOnHostText,
  onBack,
}: {
  detail: CrumbsPullRequest | null;
  threadRef: ScopedThreadRef | null;
  toneClassName: string | null;
  repositoryUrl: string | null;
  openOnHostText: string;
  onBack: (() => void) | undefined;
}) {
  const gt = useGT();
  const openLink = useOpenLink(threadRef);
  const ready = detail !== null && toneClassName !== null;
  return (
    <div className="flex h-10 min-w-0 items-center gap-1.5 pl-4 text-sm text-muted-foreground sm:text-xs">
      {ready ? (
        <>
          {onBack ? <BackButton onBack={onBack} /> : null}
          <SharedTooltipTrigger
            render={
              repositoryUrl ? (
                <button
                  type="button"
                  onClick={(event) => void openLink(repositoryUrl, { event }).catch(console.error)}
                  onAuxClick={(event) => {
                    if (event.button === 1)
                      void openLink(repositoryUrl, { event }).catch(console.error);
                  }}
                  className="min-w-0 max-w-[40%] shrink-[2] cursor-pointer truncate text-left underline-offset-2 hover:text-foreground hover:underline"
                >
                  {detail.repository}
                </button>
              ) : (
                <span className="min-w-0 max-w-[40%] shrink-[2] truncate">{detail.repository}</span>
              )
            }
            label={
              repositoryUrl
                ? gt`Open ${{ repository: detail.repository }} repository`
                : detail.repository
            }
          />
          <ChevronRightIcon aria-hidden className="size-3 shrink-0 opacity-60" />
          <SharedTooltipTrigger
            render={
              <span className="min-w-0 truncate font-medium text-foreground">{detail.title}</span>
            }
            label={detail.title}
          />
          <NumberLink
            detail={detail}
            threadRef={threadRef}
            toneClassName={toneClassName}
            openOnHostText={openOnHostText}
          />
        </>
      ) : null}
    </div>
  );
}
