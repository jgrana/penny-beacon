import { addDays, startOfDay } from 'date-fns';
import type { EventRange } from '../utils/event-fetch-range';

/** The days the Penny home shows: today and the next six. */
export function pennyEventRange(today: Date): EventRange {
  const start = startOfDay(today);
  return { startMs: start.getTime(), endMs: addDays(start, 7).getTime() };
}

/**
 * Swiping the home calendar: the page on screen plus one either side, so the next swipe has
 * its events already. Page 0 starts today, page 1 `days` later, page -1 `days` before.
 */
export function pennyPageRange(today: Date, page: number, days: number): EventRange {
  const start = startOfDay(today);
  return {
    startMs: addDays(start, page === 0 ? 0 : (page - 1) * days).getTime(),
    endMs: addDays(start, (page + 2) * days).getTime(),
  };
}
