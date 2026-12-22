import { describe, expect, it } from 'vitest';
import { pennyPageRange } from './range';
import { copyOf, dueLabel, mergeTodos } from './todos';
import { swipeDir } from './useSwipe';

const john = { title: 'John', entity: 'todo.john_tasks', member: 'John' };
const steph = { title: 'Steph', entity: 'todo.steph_tasks', member: 'Steph' };
const item = (uid: string, due?: string) => ({ uid, summary: uid, status: 'needs_action', due });

describe('shared to-dos', () => {
  it('puts due items first, soonest on top, and keeps who each belongs to', () => {
    const all = mergeTodos([john, steph], {
      'todo.john_tasks': [item('a'), item('b', '2026-12-24')], 'todo.steph_tasks': [item('c'), item('d', '2026-12-22T09:00:00')],
    });
    expect(all.map((i) => `${i.uid}:${i.list.title}`)).toEqual(['d:Steph', 'b:John', 'a:John', 'c:Steph']);
  });
  it('copes with lists that are missing or still loading', () => {
    expect(mergeTodos([john, steph], { 'todo.john_tasks': null })).toEqual([]);
  });
  it('keeps the due date and notes when a to-do goes to someone else', () => {
    expect(copyOf(item('Call the dentist'))).toEqual({ item: 'Call the dentist' });
    expect(copyOf({ ...item('a', '2026-12-24'), description: 'ask about Friday' })).toEqual({ item: 'a', due_date: '2026-12-24', description: 'ask about Friday' });
    expect(copyOf(item('a', '2026-12-24T09:00:00-05:00'))).toEqual({ item: 'a', due_datetime: '2026-12-24T09:00:00-05:00' });
  });
  it('labels due dates', () => {
    const now = new Date(2026, 11, 21, 23, 30);
    expect(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-24', '2027-01-05', null].map((d) => dueLabel(d, now)))
      .toEqual(['Overdue', 'Today', 'Tomorrow', 'Thursday', 'Jan 5', null]);
  });
});

describe('calendar swipes', () => {
  it('only counts clearly sideways moves', () => {
    expect([swipeDir(-200, 20), swipeDir(200, -20), swipeDir(-40, 0), swipeDir(-100, 90)]).toEqual([1, -1, 0, 0]);
  });
  it('loads the page on screen and its neighbours', () => {
    const today = new Date(2026, 11, 21, 15);
    const d = (r: { startMs: number; endMs: number }) => [new Date(r.startMs).toDateString(), new Date(r.endMs).toDateString()];
    expect(d(pennyPageRange(today, 0, 5))).toEqual(['Mon Dec 21 2026', 'Thu Dec 31 2026']);
    expect(d(pennyPageRange(today, 2, 5))).toEqual(['Sat Dec 26 2026', 'Sun Jan 10 2027']);
    expect(d(pennyPageRange(today, -1, 5))).toEqual(['Fri Dec 11 2026', 'Sat Dec 26 2026']);
  });
});
