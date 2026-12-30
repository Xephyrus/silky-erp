/** Keys under `hr.*` → `holiday` — keep zh-CN / en in sync. */
export const hrHolidayMessages = {
  'hr.holiday.add': 'Add holiday',
  'hr.holiday.created': 'Holiday {date} added',
  'hr.holiday.date': 'Date',
  'hr.holiday.dateRequired': 'Select a holiday date',
  'hr.holiday.deleteConfirm': 'Delete holiday {date}?',
  'hr.holiday.deleted': 'Holiday {date} deleted',
  'hr.holiday.empty': 'No holidays',
  'hr.holiday.exists': 'This date is already registered as a holiday',
  'hr.holiday.invalidDate': 'Enter a valid date',
  'hr.holiday.invalidRange': 'Invalid holiday date range',
  'hr.holiday.lede': 'Maintain tenant holidays; holidays are excluded from shift compare and never produce missing-punch deductions.',
  'hr.holiday.name': 'Name',
  'hr.holiday.namePlaceholder': 'Optional; defaults to the date',
  'hr.holiday.nameTooLong': 'Holiday name must be at most 120 characters',
  'hr.holiday.notFound': 'Holiday not found',
  'hr.holiday.title': 'Holidays',
} as const;
