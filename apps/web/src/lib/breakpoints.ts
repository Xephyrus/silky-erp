/**
 * Console responsive breakpoints — keep in sync with Tailwind defaults
 * and docs/UI_GUIDELINES.md.
 *
 * - `lg` (1024): shell — fixed sidebar vs Sheet drawer
 * - `md` (768): content density — padding, header stack, toolbar
 */
export const CONSOLE_BREAKPOINTS = {
  /** Shell: desktop fixed aside when `(min-width: 1024px)`. */
  shell: 1024,
  /** Content density: comfortable layout when `(min-width: 768px)`. */
  density: 768,
} as const;

export const SHELL_MEDIA_QUERY = `(min-width: ${CONSOLE_BREAKPOINTS.shell}px)`;
export const DENSITY_MEDIA_QUERY = `(min-width: ${CONSOLE_BREAKPOINTS.density}px)`;
