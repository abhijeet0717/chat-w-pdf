import { describe, expect, it } from 'vitest';

import { formatRelativeTime } from './format.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const format = (time: Date) => formatRelativeTime(time, NOW, 'en');

describe('formatRelativeTime', () => {
  it.each([
    ['under a minute', ago(30_000), 'Just now'],
    ['a few minutes', ago(5 * 60_000), '5 minutes ago'],
    ['a few hours', ago(3 * 3_600_000), '3 hours ago'],
    ['one day', ago(30 * 3_600_000), 'yesterday'],
    ['several days', ago(4 * 86_400_000), '4 days ago'],
  ])('describes %s', (_name, time, expected) => {
    expect(format(time)).toBe(expected);
  });

  it('shows a date after a week, with the year only when it differs', () => {
    expect(format(new Date('2026-11-12T09:00:00Z'))).toBe('Nov 12');
    expect(format(new Date('2025-11-12T09:00:00Z'))).toBe('Nov 12, 2025');
  });

  it('treats times slightly in the future, from clock skew, as just now', () => {
    expect(format(new Date(NOW.getTime() + 5_000))).toBe('Just now');
  });
});
