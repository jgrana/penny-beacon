import { addDays, startOfDay } from 'date-fns';
import type { EventRange } from '../utils/event-fetch-range';

/** The days the Penny home shows: today and the next six. */
export function pennyEventRange(today: Date): EventRange {
  const start = startOfDay(today);
  return { startMs: start.getTime(), endMs: addDays(start, 7).getTime() };
}
