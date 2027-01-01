import { describe, expect, it } from 'vitest';
import { layoutDay, type Slot } from './day-layout';

const day = new Date(2027, 0, 5);
const at = (h: number, m = 0) => new Date(2027, 0, 5, h, m);
const ev = (id: string, s: Date, e: Date, busy = false) => ({ id, s, e, busy });
type E = ReturnType<typeof ev>;
/** Two drawn blocks that share pixels. */
const touching = (slots: Slot<E>[]) => slots.flatMap((a, i) => slots.slice(i + 1).filter((b) =>
  a.top + a.height - 3 > b.top && b.top + b.height - 3 > a.top
  && a.lane / a.lanes < (b.lane + 1) / b.lanes - 1e-9 && b.lane / b.lanes < (a.lane + 1) / a.lanes - 1e-9).map((b) => `${a.ev.id}+${b.ev.id}`));
const by = (slots: Slot<E>[], id: string) => slots.find((s) => s.ev.id === id)!;

describe('a day in the calendar', () => {
  it('leaves the walk alone when half an hour of work ends as it starts', () => {
    const r = layoutDay([ev('work', at(11, 30), at(12), true), ev('walk', at(12), at(14))], day, 8, 20, 250);
    expect(touching(r)).toEqual([]);
    expect(by(r, 'work')).toMatchObject({ text: 'bar', lanes: 1 });
    expect(by(r, 'walk')).toMatchObject({ lanes: 1 });
  });
  it('puts a short event beside the next one when its words would reach into it', () => {
    const r = layoutDay([ev('call', at(11, 30), at(12)), ev('walk', at(12), at(14))], day, 8, 20, 250);
    expect(touching(r)).toEqual([]);
    expect([by(r, 'call').lane, by(r, 'walk').lane, by(r, 'walk').lanes]).toEqual([0, 1, 2]);
    expect(by(r, 'call').text).toBe('one');
  });
  it('keeps back-to-back events full width on a low calendar', () => {
    const r = layoutDay([ev('work', at(11, 30), at(12), true), ev('walk', at(12), at(14)), ev('more', at(14), at(17), true)], day, 8, 20, 113);
    expect(r.map((s) => `${s.ev.id}:${s.lanes}:${s.text}`)).toEqual(['work:1:bar', 'walk:1:one', 'more:1:one']);
  });
  it('shows the time only where there is room for it', () => {
    const text = (px: number) => layoutDay([ev('walk', at(12), at(14))], day, 8, 20, px)[0].text;
    expect([text(113), text(160), text(233), text(300)]).toEqual(['one', 'one', 'tight', 'two']);
  });
  it('stays inside the grid, late at night and over midnight', () => {
    const r = layoutDay([ev('late', at(19, 55), at(20)), ev('all night', at(18), new Date(2027, 0, 6, 9)), ev('from yesterday', new Date(2027, 0, 4, 22), at(9)), ev('early', at(5), at(7))], day, 8, 20, 250);
    expect(r.map((s) => s.ev.id).sort()).toEqual(['all night', 'from yesterday', 'late']);
    for (const s of r) { expect(s.top).toBeGreaterThanOrEqual(0); expect(s.top + s.height).toBeLessThanOrEqual(250.01); }
  });
  it('never draws one block over another, whatever the day looks like', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let k = 0; k < 400; k += 1) {
      const list = Array.from({ length: 1 + rnd(9) }, (_, i) => { const s = 6 * 60 + rnd(66) * 15; return ev(`${i}`, at(0, s), at(0, s + 5 + rnd(16) * 15), rnd(2) === 0); });
      expect(touching(layoutDay(list, day, 6, 23, 120 + rnd(300)))).toEqual([]);
    }
  });
});
