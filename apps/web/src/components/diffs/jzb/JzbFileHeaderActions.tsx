import type { ContextMenuItem } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { EllipsisIcon } from "lucide-react";

import { Button } from "../../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../../ui/menu";

function HostMenuItem<T extends string>({
  item,
  onSelect,
}: {
  readonly item: ContextMenuItem<T>;
  readonly onSelect: (id: T) => void;
}) {
  if (item.children === undefined) {
    return (
      <MenuItem disabled={item.disabled === true} onClick={() => onSelect(item.id)}>
        {item.label}
      </MenuItem>
    );
  }
  return (
    <MenuSub>
      <MenuSubTrigger>{item.label}</MenuSubTrigger>
      <MenuSubPopup>
        {item.children.map((child) => (
          <HostMenuItem key={child.id} item={child} onSelect={onSelect} />
        ))}
      </MenuSubPopup>
    </MenuSub>
  );
}

/* JZB UI's checkbox: the check draws itself in when marked. A transition, not an animation, so
   headers the virtualizer remounts show their state without replaying it. */
export function JzbCheckMark({ checked }: { readonly checked: boolean }) {
  return (
    <span
      aria-hidden
      data-checked={checked || undefined}
      className="group/mark flex size-4 shrink-0 items-center justify-center rounded-sm border border-foreground/20 transition-colors duration-150 ease-out data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
    >
      <svg
        className="size-3 text-current"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
        viewBox="0 0 24 24"
      >
        <path
          d="M5.252 12.7 10.2 18.63 18.748 5.37"
          className="opacity-0 transition-[stroke-dashoffset,opacity] duration-220 ease-out [stroke-dasharray:24] [stroke-dashoffset:-24] group-data-checked/mark:opacity-100 group-data-checked/mark:[stroke-dashoffset:0] motion-reduce:transition-opacity"
        />
      </svg>
    </span>
  );
}

/* Buttons, not labels: the diff header toggles its file on any click that is not a button. */
export function JzbFileHeaderActions<A extends string>({
  reviewed,
  onReviewedChange,
  onOpenFile,
  onCopyPath,
  hostItems,
  onHostAction,
}: {
  readonly reviewed: boolean | null;
  readonly onReviewedChange: (reviewed: boolean) => void;
  readonly onOpenFile: () => void;
  readonly onCopyPath: () => void;
  /** Open-in-editor actions the host can run; read only while the menu is open. */
  readonly hostItems: () => readonly ContextMenuItem<A>[];
  readonly onHostAction: (id: A) => void;
}) {
  const gt = useGT();
  return (
    <span className="ms-2 flex shrink-0 items-center gap-0.5 [--control-radius:9999px]">
      {reviewed === null ? null : (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          role="checkbox"
          aria-checked={reviewed}
          aria-label={gt`Reviewed`}
          onClick={(event) => {
            event.stopPropagation();
            onReviewedChange(!reviewed);
          }}
        >
          <JzbCheckMark checked={reviewed} />
          <span aria-hidden className="@max-[26rem]:hidden">
            <T context="diff file marked as reviewed">Reviewed</T>
          </span>
        </Button>
      )}
      <Menu>
        <MenuTrigger
          render={<Button type="button" size="icon-xs" variant="ghost-muted" />}
          aria-label={gt`File actions`}
          onClick={(event) => event.stopPropagation()}
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end" className="min-w-44">
          <MenuItem onClick={onOpenFile}>
            <T context="opens the file in T3 Code">Open file</T>
          </MenuItem>
          <MenuItem onClick={onCopyPath}>
            <T>Copy path</T>
          </MenuItem>
          <HostMenuItems items={hostItems} onSelect={onHostAction} />
        </MenuPopup>
      </Menu>
    </span>
  );
}

function HostMenuItems<A extends string>({
  items,
  onSelect,
}: {
  readonly items: () => readonly ContextMenuItem<A>[];
  readonly onSelect: (id: A) => void;
}) {
  const hostItems = items();
  if (hostItems.length === 0) return null;
  return (
    <>
      <MenuSeparator />
      {hostItems.map((item) => (
        <HostMenuItem key={item.id} item={item} onSelect={onSelect} />
      ))}
    </>
  );
}
