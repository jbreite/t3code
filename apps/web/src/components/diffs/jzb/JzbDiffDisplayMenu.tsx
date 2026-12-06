import { T, useGT } from "gt-react";
import { SlidersHorizontalIcon } from "lucide-react";

import { Button } from "../../ui/button";
import {
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  Menu,
  MenuTrigger,
} from "../../ui/menu";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";

type DiffLayout = "stacked" | "split";

export function JzbDiffDisplayMenu(props: {
  readonly layout: DiffLayout;
  readonly onLayoutChange: (layout: DiffLayout) => void;
  readonly wordWrap: boolean;
  readonly onWordWrapChange: (wordWrap: boolean) => void;
  readonly ignoreWhitespace: boolean;
  readonly onIgnoreWhitespaceChange: (ignoreWhitespace: boolean) => void;
  readonly testFileCount: number;
  readonly hideTestFiles: boolean;
  readonly onHideTestFilesChange: (hideTestFiles: boolean) => void;
  readonly fileTreeSide: "left" | "right";
  readonly onFileTreeSideChange: (side: "left" | "right") => void;
}) {
  const gt = useGT();
  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={<Button type="button" size="icon-sm" variant="ghost-muted" />}
            aria-label={gt`Display options`}
          />
        }
        label={gt`Display options`}
      >
        <SlidersHorizontalIcon className="size-3.5" />
      </SharedTooltipTrigger>
      <MenuPopup align="end" className="min-w-52">
        <MenuGroup>
          <MenuGroupLabel>
            <T context="diff display options">Layout</T>
          </MenuGroupLabel>
          <MenuRadioGroup
            value={props.layout}
            onValueChange={(value) => {
              if (value === "stacked" || value === "split") props.onLayoutChange(value);
            }}
          >
            <MenuRadioItem value="stacked" closeOnClick={false}>
              <T context="diff layout">Stacked</T>
            </MenuRadioItem>
            <MenuRadioItem value="split" closeOnClick={false}>
              <T context="diff layout">Split</T>
            </MenuRadioItem>
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>
            <T context="diff display options">File tree</T>
          </MenuGroupLabel>
          <MenuRadioGroup
            value={props.fileTreeSide}
            onValueChange={(value) => {
              if (value === "left" || value === "right") props.onFileTreeSideChange(value);
            }}
          >
            <MenuRadioItem value="left" closeOnClick={false}>
              <T context="file tree position">Left</T>
            </MenuRadioItem>
            <MenuRadioItem value="right" closeOnClick={false}>
              <T context="file tree position">Right</T>
            </MenuRadioItem>
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem
          variant="switch"
          closeOnClick={false}
          checked={props.wordWrap}
          onCheckedChange={props.onWordWrapChange}
        >
          <T>Wrap lines</T>
        </MenuCheckboxItem>
        <MenuCheckboxItem
          variant="switch"
          closeOnClick={false}
          checked={props.ignoreWhitespace}
          onCheckedChange={props.onIgnoreWhitespaceChange}
        >
          <T>Hide whitespace changes</T>
        </MenuCheckboxItem>
        {props.testFileCount > 0 ? (
          <MenuCheckboxItem
            variant="switch"
            closeOnClick={false}
            checked={props.hideTestFiles}
            onCheckedChange={props.onHideTestFilesChange}
          >
            <T>Hide test files</T>
          </MenuCheckboxItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
