/** calendar(op): the ops that read and the ops that write. */
export const CALENDAR_READ_OPS = Object.freeze([
  'list',
  'query',
  'focus',
  'dates',
  'get_event',
  'get_reminders',
] as const);
export const CALENDAR_WRITE_OPS = Object.freeze([
  'create_calendar',
  'create_event',
  'update_event',
  'delete_event',
  'restore_event',
  'move_occurrence',
  'complete_occurrence',
  'skip_occurrence',
  'set_reminders',
] as const);
