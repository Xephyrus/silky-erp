import { BadRequestException } from '@nestjs/common';

export function normalizeNotes(value?: string | null): string | null {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 500) {
    throw new BadRequestException('common.notesMaxLength');
  }
  return trimmed;
}
