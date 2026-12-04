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
  --diffs-fg-number-override: ${LINE_NUMBER};
  --diffs-fg-number-addition-override: ${LINE_NUMBER};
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
export const JZB_TREE_UNSAFE_CSS = `
  :host {
    --trees-hover-bg-override: ${HOVER};
    --trees-selected-bg-override: light-dark(lch(94 1 272), lch(14 1 272));
  }
  button[data-type='item'], button[data-type='item']::before {
    border-radius: 5px;
    transition: none !important;
  }
`;
