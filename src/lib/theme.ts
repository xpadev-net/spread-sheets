/**
 * Canvas can't read CSS custom properties directly, so the renderer resolves
 * them into this plain object once per draw. Every colour is themeable via
 * `--ss-*` custom properties on (or above) the `.ss-viewport` element; see
 * style.css for the defaults, the `prefers-color-scheme: dark` palette and
 * the `forced-colors` (high contrast) mapping.
 */
export type GridTheme = {
  bg: string;
  text: string;
  gridLine: string;
  headerBg: string;
  headerText: string;
  headerBorder: string;
  headerSelectedBg: string;
  headerSelectedText: string;
  accent: string;
  selectionFill: string;
  warning: string;
  warningText: string;
  checkboxBorder: string;
  checkboxCheck: string;
  fontFamily: string;
};

const TOKENS: Record<keyof GridTheme, [cssVar: string, fallback: string]> = {
  bg: ["--ss-bg", "#ffffff"],
  text: ["--ss-text", "#1f1f1f"],
  gridLine: ["--ss-grid-line", "#e0e0e0"],
  headerBg: ["--ss-header-bg", "#f8f9fa"],
  headerText: ["--ss-header-text", "#5f6368"],
  headerBorder: ["--ss-header-border", "#c4c7c5"],
  headerSelectedBg: ["--ss-header-selected-bg", "#d3e3fd"],
  headerSelectedText: ["--ss-header-selected-text", "#1f1f1f"],
  accent: ["--ss-accent", "#1a73e8"],
  selectionFill: ["--ss-selection-fill", "rgba(26, 115, 232, 0.08)"],
  warning: ["--ss-warning", "#d93025"],
  warningText: ["--ss-warning-text", "#ffffff"],
  checkboxBorder: ["--ss-checkbox-border", "#5f6368"],
  checkboxCheck: ["--ss-checkbox-check", "#ffffff"],
  fontFamily: ["--ss-font-family", "system-ui, sans-serif"],
};

export const DEFAULT_THEME: GridTheme = Object.fromEntries(
  Object.entries(TOKENS).map(([k, [, fallback]]) => [k, fallback]),
) as GridTheme;

export function resolveTheme(el: Element): GridTheme {
  const style = getComputedStyle(el);
  const theme = { ...DEFAULT_THEME };
  for (const key of Object.keys(TOKENS) as (keyof GridTheme)[]) {
    const [cssVar, fallback] = TOKENS[key];
    theme[key] = style.getPropertyValue(cssVar).trim() || fallback;
  }
  return theme;
}
