/**
 * Format an ISO timestamp in the user's local timezone.
 */
export function formatLocalDateTime(isoString) {
  if (!isoString) return 'No due date';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Invalid date';

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/**
 * Convert an ISO timestamp to the YYYY-MM-DDTHH:mm local string expected by <input type="datetime-local">.
 */
export function toDateTimeLocalValue(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  const pad = (n) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

/**
 * Convert a <input type="datetime-local"> value to an ISO UTC string, or null if empty.
 */
export function fromDateTimeLocalValue(localValue) {
  if (!localValue) return null;
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function isTaskOverdue(task, now = new Date()) {
  if (!task || task.completed || !task.dueDate) return false;
  return new Date(task.dueDate).getTime() < now.getTime();
}

export function isTaskDueToday(task, now = new Date()) {
  if (!task || task.completed || !task.dueDate) return false;
  const due = new Date(task.dueDate);
  if (Number.isNaN(due.getTime())) return false;
  if (due.getTime() < now.getTime()) return false;

  return (
    due.getFullYear() === now.getFullYear() &&
    due.getMonth() === now.getMonth() &&
    due.getDate() === now.getDate()
  );
}
