const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * When something happened, as people say it: "Just now", "5 minutes ago",
 * "yesterday", then a date for anything older than a week. `locale` defaults to
 * the browser's.
 */
export function formatRelativeTime(
  time: Date,
  now: Date,
  locale?: string,
): string {
  const elapsed = Math.max(0, now.getTime() - time.getTime());
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

  if (elapsed < MINUTE) {
    return 'Just now';
  }
  if (elapsed < HOUR) {
    return relative.format(-Math.floor(elapsed / MINUTE), 'minute');
  }
  if (elapsed < DAY) {
    return relative.format(-Math.floor(elapsed / HOUR), 'hour');
  }
  if (elapsed < 7 * DAY) {
    return relative.format(-Math.floor(elapsed / DAY), 'day');
  }
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(time.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(time);
}
