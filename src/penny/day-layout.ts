/**
 * Where a day's events go in the dashboard's calendar. The grid can be less than 250 pixels high for 12 hours, so half an
 * hour is not enough for a word. A short event is drawn taller than it lasts, and everything that the drawn block touches
 * (not only what overlaps in time) goes beside it, so no text ever lies on other text. "Busy" says nothing that its
 * stripes don't say, so a short one keeps its true height and has no word.
 */
export interface Slot<T> {
  ev: T;
  /** Pixels from the top of the grid. */
  top: number;
  height: number;
  lane: number;
  lanes: number;
  /** two: title and time; tight: the same, smaller; one: only the title; bar: no text. */
  text: 'two' | 'tight' | 'one' | 'bar';
}

const TWO_LINES = 46;
const TIGHT = 36;
/** One line, easy to tap; and the least it can do with when the next event starts right after. */
const ONE_LINE = 26;
const ONE_LINE_MIN = 20;
const BAR = 4;
/** Blocks are drawn 3 pixels shorter than their slot, so slots may reach this far into each other. */
const SLACK = 2;

export function layoutDay<T extends { s: Date; e: Date; busy: boolean }>(events: T[], day: Date, h0: number, h1: number, px: number): Slot<T>[] {
  const hour = px / (h1 - h0);
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  // By the clock, not by milliseconds: a day with a clock change has 23 or 25 hours.
  const y = (d: Date) => Math.max(0, Math.min(px, (d <= day ? -1 : d >= next ? 24 - h0 : d.getHours() + d.getMinutes() / 60 - h0) * hour));
  const today = events.filter((ev) => ev.s < next && ev.e > day);
  const starts = today.map((ev) => y(ev.s));
  const slots: Slot<T>[] = [];
  for (const ev of today) {
    const a = y(ev.s);
    const b = y(ev.e);
    if (b <= 0 || a >= px) continue;
    const room = Math.min(px, ...starts.filter((t) => t >= b - 0.01 && t > a)) - a;
    const least = ev.busy ? BAR : Math.max(ONE_LINE_MIN, Math.min(ONE_LINE, room));
    const height = Math.min(px, Math.max(b - a, least));
    slots.push({
      ev, top: Math.min(a, px - height), height, lane: 0, lanes: 1,
      text: height >= TWO_LINES ? 'two' : height >= TIGHT ? 'tight' : height >= ONE_LINE_MIN ? 'one' : 'bar',
    });
  }
  slots.sort((p, q) => p.top - q.top || q.height - p.height);
  // Everything that hangs together shares the same number of lanes, so neighbours are equally wide and never meet.
  let group: Slot<T>[] = [];
  let ends: number[] = [];
  const close = () => { for (const s of group) s.lanes = ends.length; group = []; ends = []; };
  for (const s of slots) {
    if (ends.every((end) => end <= s.top + SLACK)) close();
    const free = ends.findIndex((end) => end <= s.top + SLACK);
    s.lane = free < 0 ? ends.length : free;
    ends[s.lane] = s.top + s.height;
    group.push(s);
  }
  close();
  return slots;
}
