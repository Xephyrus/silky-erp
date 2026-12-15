/**
 * Dialog overlay dismiss convention (inspired by EasyPost `DIALOG_MASK`):
 * - Forms / editable content: do not close on overlay click (avoid losing input)
 * - View / preview only: allow overlay click to close
 *
 * Maps to Base UI Dialog `disablePointerDismissal`
 * (`true` = block outside press; `false` = allow).
 */
export const DIALOG_MASK = {
  /** Form / editable → block overlay dismiss */
  form: true,
  /** View / preview → allow overlay dismiss */
  view: false,
} as const;

export type DialogMaskKind = keyof typeof DIALOG_MASK;
