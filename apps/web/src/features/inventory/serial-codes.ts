/** Split comma / semicolon / newline serial input into trimmed unique-order codes. */
export function parseSerialCodesInput(raw: string | undefined | null): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(/[\n,;]+/)
    .map((code) => code.trim())
    .filter(Boolean);
}
