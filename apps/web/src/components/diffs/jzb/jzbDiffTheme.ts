import "./openMono.css";

/* The JZB look for the Diff pane, layered on top of DIFF_VIEW_UNSAFE_CSS through the
   viewer's unsafeCSSExtra hook. Every value lives here so upstream merges rarely touch it.
   Light values are derived from the dark ones. */

const SURFACE = "light-dark(lch(99.2 0.4 272), lch(9.2 0.85 272))";
const TEXT = "light-dark(lch(14 2 272), lch(90.5 1.2 272))";
const TEXT_DIM = "light-dark(lch(46 1.4 272), lch(63.3 1.4 272))";
const LINE_NUMBER = "light-dark(lch(68 1.2 272), lch(37 1.2 272))";
const HOVER = "light-dark(lch(96.4 0.8 272), lch(12 0.9 272))";
const CARD_EDGE = "light-dark(lch(91 1 272), lch(16 1 272))";
const ADDITION = "light-dark(lch(94.5 12 149), lch(20.5 17.2 148.7))";
const ADDITION_EMPHASIS = "light-dark(lch(88 26 149), lch(28 26 148.7))";
const ADDITION_BAR = "light-dark(lch(58 62 142), lch(70 70 142))";
const DELETION = "light-dark(lch(96 6 16), lch(14 8.6 15.6))";
const DELETION_EMPHASIS = "light-dark(lch(90 16 16), lch(21 16 15.6))";
const DELETION_BAR = "light-dark(lch(56 60 29), lch(60 60 29))";
const COUNT_ADDED = "light-dark(lch(48 62 142), lch(80 80 142))";
const COUNT_DELETED = "light-dark(lch(50 68 29), lch(65.2 73 29))";

export const JZB_TEXT_DIM = TEXT_DIM;

export const JZB_FILE_NAME_COLOR: Partial<Record<string, string>> = {
  change: TEXT,
  new: COUNT_ADDED,
  deleted: COUNT_DELETED,
};

/* Each file is a card: inset from the pane edges with a gap between cards. The virtualizer owns
   vertical placement, so spacing goes through its layout, never CSS margins. */
export const JZB_CODE_VIEW_LAYOUT = { paddingTop: 12, paddingBottom: 12, gap: 12 } as const;
export const JZB_CODE_VIEW_CLASS = "px-3";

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

/* Card edge drawn with an outline so it adds no height the virtualizer doesn't know about.
   !important because the app's global outline-color rule on * outranks :host. */
:host {
  display: block !important;
  border-radius: 8px !important;
  overflow: clip !important;
  outline: 1px solid ${CARD_EDGE} !important;
  outline-offset: -1px !important;
}

/* JzbFileTitle renders the name and folder in the filename slot instead. */
[data-header-content] > [data-change-icon],
[data-header-content] > [data-title] {
  display: none !important;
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
    --trees-search-bg-override: transparent;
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
  /* Top edge and height match the first diff card's header (CodeView paddingTop 12, header 32). */
  [data-file-tree-search-container] { padding: 12px 2px 8px; }
  [data-file-tree-search-input] {
    box-sizing: border-box;
    height: 32px;
    margin-block: 0;
    padding-inline-start: 30px;
    background: ${FILTER_ICON} 10px center / 14px no-repeat;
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
