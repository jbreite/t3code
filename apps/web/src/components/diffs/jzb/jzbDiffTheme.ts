import "./openMono.css";

/* The JZB look for the Diff pane, layered on top of DIFF_VIEW_UNSAFE_CSS through the
   viewer's unsafeCSSExtra hook. Every value lives here so upstream merges rarely touch it.
   Light values are derived from the dark ones. */

const SURFACE = "light-dark(lch(99.2 0.4 272), lch(9.2 0.85 272))";
const TEXT = "light-dark(lch(14 2 272), lch(90.5 1.2 272))";
const TEXT_DIM = "light-dark(lch(46 1.4 272), lch(63.3 1.4 272))";
const LINE_NUMBER = "light-dark(lch(68 1.2 272), lch(37 1.2 272))";
const HOVER = "light-dark(lch(96.4 0.8 272), lch(12 0.9 272))";
const CARD_EDGE = "light-dark(lch(87 1.5 272), lch(16 1 272))";
const CONTROL = "light-dark(rgb(0 0 0 / 5%), rgb(255 255 255 / 6%))";
const CONTROL_BORDER = "light-dark(rgb(0 0 0 / 16%), rgb(255 255 255 / 20%))";
const ADDITION = "light-dark(lch(94.5 12 149), lch(20.5 17.2 148.7))";
const ADDITION_EMPHASIS = "light-dark(lch(88 26 149), lch(28 26 148.7))";
const ADDITION_BAR = "light-dark(lch(58 62 142), lch(70 70 142))";
const DELETION = "light-dark(lch(96 6 16), lch(14 8.6 15.6))";
const DELETION_EMPHASIS = "light-dark(lch(90 16 16), lch(21 16 15.6))";
const DELETION_BAR = "light-dark(lch(56 60 29), lch(60 60 29))";
const COUNT_ADDED = "light-dark(lch(48 62 142), lch(80 80 142))";
const COUNT_DELETED = "light-dark(lch(50 68 29), lch(65.2 73 29))";

export const JZB_TEXT_DIM = TEXT_DIM;
export const JZB_SURFACE = SURFACE;
export const JZB_CARD_EDGE = CARD_EDGE;

export const JZB_FILE_NAME_COLOR: Partial<Record<string, string>> = {
  change: TEXT,
  new: COUNT_ADDED,
  deleted: COUNT_DELETED,
};

/* Each file is a card: inset from the pane edges with a gap between cards. The virtualizer owns
   vertical placement, so spacing goes through its layout, never CSS margins. No top padding: the
   first card starts where pinned headers stick, 12px under the bar. */
export const JZB_CODE_VIEW_LAYOUT = { paddingTop: 0, paddingBottom: 12, gap: 12 } as const;
/* The scrollbar lane is always reserved and taken out of the right padding, so cards end where
   the toolbar above them does whether or not the list scrolls. */
export const JZB_CODE_VIEW_CLASS =
  "ps-3 pe-[calc(12px-var(--app-scrollbar-width))] [scrollbar-gutter:stable]";

export const JZB_DIFF_OPTIONS = {
  diffIndicators: "bars",
  lineDiffType: "word-alt",
} as const;

export const JZB_DIFF_UNSAFE_CSS = `
:host {
  --diffs-bg-addition-emphasis: ${ADDITION_EMPHASIS} !important;
  --diffs-bg-deletion-emphasis: ${DELETION_EMPHASIS} !important;
}

[data-diffs-header],
[data-diff],
[data-file],
[data-error-wrapper],
[data-virtualizer-buffer] {
  --code-background: ${SURFACE} !important;
  --code-foreground: ${TEXT} !important;
  --diffs-font-family: "OpenMono", var(--font-mono) !important;
  --diffs-font-features: "calt" 0, "liga" 0;
  /* Pierre resolves --diffs-fg-number on the host, so the override alone never reaches
     context lines; redefining the variable here does. */
  --diffs-fg-number: ${LINE_NUMBER};
  --diffs-fg-number-override: ${LINE_NUMBER};
  --diffs-fg-number-addition-override: ${ADDITION_BAR};
  --diffs-fg-number-deletion-override: ${LINE_NUMBER};
  --diffs-bg-context-override: ${SURFACE};
  --diffs-bg-hover-override: ${HOVER};
  --diffs-bg-separator-override: ${SURFACE};
  --diffs-bg-buffer-override: ${SURFACE};
  --diffs-bg-addition-override: ${ADDITION};
  --diffs-bg-addition-number-override: ${ADDITION};
  --diffs-bg-addition-hover-override: ${ADDITION};
  --diffs-bg-addition-emphasis: ${ADDITION_EMPHASIS} !important;
  --diffs-bg-deletion-override: ${DELETION};
  --diffs-bg-deletion-number-override: ${DELETION};
  --diffs-bg-deletion-hover-override: ${DELETION};
  --diffs-bg-deletion-emphasis: ${DELETION_EMPHASIS} !important;
  --diffs-addition-color-override: ${ADDITION_BAR};
  --diffs-deletion-color-override: ${DELETION_BAR};
}

/* Pierre blends changed-line tints 80-85% toward the surface; these colors are final. */
[data-line-type="change-addition"],
[data-line-type="change-deletion"] {
  --mix-light: 0% !important;
  --mix-dark: 0% !important;
}

/* Wrapped continuation rows get a hanging indent so they don't read as new lines. */
[data-overflow="wrap"] [data-line] {
  padding-inline-start: 4ch;
  text-indent: -4ch;
}

/* The card edge is an overlay: an outline or border paints under the code rows, whose change
   backgrounds would hide it. As a pseudo-element it adds no height the virtualizer doesn't know
   about. */
:host {
  display: block !important;
  /* Lets header controls fold away in a narrow card. */
  container-type: inline-size;
  position: relative;
  border-radius: 8px !important;
  overflow: clip !important;
  outline: none !important;
  view-timeline: --jzb-card block;
}
/* A card's pinned header rides down to its bottom as the card scrolls away, and covers the
   rounded bottom corners. This outline fades in over the last 8px before that, above the header. */
:host::before {
  content: "" !important;
  position: absolute !important;
  inset: auto 0 0 !important;
  height: 16px !important;
  z-index: 7 !important;
  border: 1px solid ${CARD_EDGE} !important;
  border-top: 0 !important;
  border-radius: 0 0 8px 8px !important;
  pointer-events: none !important;
  opacity: 0;
}
@supports (animation-timeline: view()) {
  :host::before {
    animation: jzb-card-end linear both;
    animation-timeline: --jzb-card;
    animation-range: cover calc(100% - 40px) cover calc(100% - 32px);
  }
}
@keyframes jzb-card-end {
  to {
    opacity: 1;
  }
}
/* !important: the page's own rules (Tailwind's border reset) outrank :host styles here. */
:host::after {
  content: "" !important;
  position: absolute !important;
  inset: 0 !important;
  z-index: 5 !important;
  border: 1px solid ${CARD_EDGE} !important;
  border-left-color: transparent !important;
  border-radius: inherit !important;
  pointer-events: none !important;
}
/* The left edge lives in the gutter instead, under the change bars, so a bar replaces the edge
   beside its line rather than sitting inside it. */
:is([data-unified], [data-deletions]) > [data-gutter]::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  border-left: 1px solid ${CARD_EDGE};
  border-bottom: 1px solid ${CARD_EDGE};
  border-bottom-left-radius: 8px;
  pointer-events: none;
}
/* Cards end at their last line: no horizontal scrollbar lane below it. Unwrapped lines still
   scroll sideways by trackpad or shift-wheel. DiffPanel's itemPaddingBottom matches. */
[data-code] {
  padding-bottom: 0 !important;
  scrollbar-width: none !important;
}

/* JzbFileTitle renders the name and folder in the filename slot instead. */
[data-header-content] > [data-change-icon],
[data-header-content] > [data-title] {
  display: none !important;
}

/* The slots wrap their content in block divs; as flex rows the title, counts and actions share
   one centre line, and the title's folder truncates when the actions need the room. */
::slotted([slot="header-filename-suffix"]),
::slotted([slot="header-metadata"]) {
  display: flex !important;
  align-items: center;
  min-width: 0;
}

[data-diffs-header] {
  column-gap: 12px;
}

/* The add-comment button takes the hovered line's number slot instead of spilling over the
   number and into the code. */
[data-column-number] [data-gutter-utility-slot] {
  left: 0 !important;
  right: 4px !important;
  justify-content: flex-end !important;
}
[data-column-number] [data-utility-button] {
  margin-inline: 0 !important;
}
[data-column-number]:has([data-gutter-utility-slot]) [data-line-number-content],
[data-column-number]:has([data-gutter-utility-slot])::after {
  visibility: hidden;
}

/* The hunk expander's chevron lines up under the file header's fold chevron. */
[data-separator] [data-expand-button] {
  justify-content: flex-start !important;
}

/* Thin solid change bars, as in Linear; Pierre's are 4px and stipple deletions. */
[data-indicators="bars"]
  [data-column-number]:is([data-line-type="change-addition"], [data-line-type="change-deletion"])::before {
  width: 2px;
  z-index: 2;
}
[data-indicators="bars"] [data-column-number][data-line-type="change-addition"]::before {
  background-color: ${ADDITION_BAR};
}
[data-indicators="bars"] [data-column-number][data-line-type="change-deletion"]::before {
  background-image: none;
  background-color: ${DELETION_BAR};
}

/* Deleted lines show a minus instead of their old line number, leaving one column of numbers. */
[data-column-number][data-line-type="change-deletion"] {
  color: transparent !important;
}
[data-column-number][data-line-type="change-deletion"]::after {
  content: "−";
  position: absolute;
  inset-inline-end: 7.8px;
  color: ${DELETION_BAR};
}

[data-diffs-header] {
  border-bottom: 1px solid ${CARD_EDGE} !important;
  font-weight: 450;
}

[data-diffs-header]:hover {
  box-shadow: none;
}

/* Pinned, the header reads as its card's top: own rounded corners and edges, over a band of pane
   background that hides code peeking above it while Pierre's sticky window catches up during fast
   scrolls. Unpinned, the card's clip cuts the band off. */
[data-diffs-header],
[data-diffs-header]:hover {
  background-color: transparent !important;
}
/* Above the card's edge overlay (:host::after), whose straight sides would otherwise show past
   the pinned header's rounded corners. */
[data-diffs-header] {
  z-index: 6 !important;
}
[data-diffs-header]::before,
[data-diffs-header]::after {
  content: "";
  position: absolute;
  inset-inline: 0;
  z-index: -1;
  pointer-events: none;
}
[data-diffs-header]::before {
  top: -12px;
  height: 20px;
  background-color: var(--background);
}
[data-diffs-header]::after {
  inset-block: 0;
  border-radius: 8px 8px 0 0;
  background-color: ${SURFACE};
  box-shadow:
    inset 0 1px ${CARD_EDGE},
    inset 1px 0 ${CARD_EDGE},
    inset -1px 0 ${CARD_EDGE};
}
/* A folded file is all header. */
[data-diffs-header]:not(:has(~ :not(svg, style))) {
  border-bottom-color: transparent !important;
}
[data-diffs-header]:not(:has(~ :not(svg, style)))::after {
  bottom: -1px;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px ${CARD_EDGE};
}

[data-diffs-header] [data-title] {
  color: ${TEXT} !important;
  font-weight: 500;
}

[data-diffs-header] [data-prev-name],
[data-diffs-header] [data-header-content] > :not([data-title]) {
  color: ${TEXT_DIM} !important;
}

[data-diffs-header] [data-additions-count] {
  color: ${COUNT_ADDED} !important;
}

[data-diffs-header] [data-deletions-count] {
  color: ${COUNT_DELETED} !important;
}

/* Collapsed regions sit flush on the code surface with their count centered. */
:is([data-separator="line-info"], [data-separator="line-info-basic"]) {
  --diffs-bg-separator: ${SURFACE} !important;
}
:is([data-separator="line-info"], [data-separator="line-info-basic"]) [data-separator-content] {
  justify-content: center !important;
}

:is([data-separator="line-info"], [data-separator="line-info-basic"]) [data-separator-content],
:is([data-separator="line-info"], [data-separator="line-info-basic"]) [data-expand-button] {
  color: ${TEXT_DIM} !important;
  font-size: 12px !important;
  font-weight: 500;
}

:is([data-separator="line-info"], [data-separator="line-info-basic"])[data-expand-index]
  :is([data-separator-content], [data-expand-button]):hover {
  color: ${TEXT} !important;
  background-color: ${HOVER} !important;
  transition: none;
}

[data-title] {
  transition: none;
}
`;

/* The file tree sits on the app canvas, one step darker than the diff surface. */
export const JZB_COUNT_ADDED = COUNT_ADDED;
export const JZB_COUNT_DELETED = COUNT_DELETED;

function lucideMask(body: string) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
const FOLDER_ICON = lucideMask(
  "<path d='M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'/>",
);
const FOLDER_OPEN_ICON = lucideMask(
  "<path d='m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2'/>",
);

// A data URI cannot read CSS variables, so the filter glyph carries a fixed mid-grey.
const FILTER_ICON = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#8b8d98' stroke-width='2' stroke-linecap='round'><path d='M3 6h18M7 12h10M10 18h4'/></svg>",
)}")`;

export const JZB_TREE_UNSAFE_CSS = `
  :host {
    --trees-hover-bg-override: ${HOVER};
    --trees-selected-bg-override: light-dark(lch(94 1 272), lch(14.5 1 272));
    --trees-font-size-override: 13px;
    --trees-fg-muted-override: ${TEXT_DIM};
    --trees-git-added-color-override: ${COUNT_ADDED};
    --trees-git-untracked-color-override: ${COUNT_ADDED};
    --trees-git-deleted-color-override: ${COUNT_DELETED};
    --trees-git-modified-color-override: ${TEXT};
    --trees-git-renamed-color-override: ${TEXT};
    --trees-git-lane-width-override: 0px;
    --trees-indent-guide-bg-override: ${CARD_EDGE};
    --trees-search-bg-override: ${SURFACE};
    --trees-border-color-override: ${CARD_EDGE};
    --trees-border-radius-override: 6px;
  }
  button[data-type='item'], button[data-type='item']::before {
    border-radius: 6px;
    transition: none !important;
  }
  [data-item-section='git'] { display: none; }
  /* Indent guides stay visible, as in Linear, instead of appearing only on hover. */
  [data-item-section='spacing-item'] { opacity: 1 !important; transition: none !important; }
  [data-item-section='icon'] { color: ${TEXT_DIM}; }
  button[data-item-type='file'] > [data-item-section='content'] { flex: 1 1 auto; min-width: 0; }
  [data-item-section='decoration'] {
    flex: none;
    padding-inline-start: 8px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  /* Top edge matches the first diff card's (no CodeView top padding). */
  [data-file-tree-search-container] { padding: 0 2px 8px; }
  /* JZB UI's field: a quiet fill, a faint edge on hover, and a soft accent ring on focus. */
  [data-file-tree-search-input] {
    box-sizing: border-box;
    height: 28px;
    margin-block: 0;
    border: 1px solid transparent;
    border-radius: 8px;
    padding-inline-start: 30px;
    background: ${FILTER_ICON} 10px center / 14px no-repeat, ${CONTROL};
    transition: border-color 100ms, box-shadow 100ms;
  }
  [data-file-tree-search-input]:hover { border-color: ${CONTROL_BORDER}; }
  [data-file-tree-search-input]:focus-visible,
  [data-file-tree-search-input][data-file-tree-search-input-fake-focus='true'] {
    outline: none;
    border-color: var(--ring);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--ring) 20%, transparent);
    background: ${FILTER_ICON} 10px center / 14px no-repeat, transparent;
    transition: none;
  }
  /* Folders read folder glyph, name, then a small caret: the chevron moves after the name. */
  button[data-item-type='folder'] { color: ${TEXT_DIM}; }
  button[data-item-type='folder'] > [data-item-section='content'] {
    display: flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 0;
  }
  button[data-item-type='folder'] > [data-item-section='decoration'] { display: none; }
  button[data-item-type='folder'] > [data-item-section='icon'] {
    order: 3;
    width: 12px;
    opacity: 0.8;
  }
  button[data-item-type='folder'] > [data-item-section='icon'] svg { width: 12px; height: 12px; }
  button[data-item-type='folder'] > [data-item-section='content']::before {
    content: "";
    flex: none;
    width: 15px;
    height: 15px;
    margin-inline-end: 7px;
    background-color: currentColor;
    mask: ${FOLDER_ICON} center / contain no-repeat;
  }
  button[data-item-type='folder'][aria-expanded='true'] > [data-item-section='content']::before {
    mask-image: ${FOLDER_OPEN_ICON};
  }
`;
