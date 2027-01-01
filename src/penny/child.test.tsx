import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { careDays, childrenOf, isCare, isChildTodo, keyOf, mealIdeas, withMeal } from './child';
import { ChildView } from './ChildView';
import type { Hass } from './useParentHass';

const member = (o: Partial<FamilyMember>): FamilyMember => ({ id: 'kid', name: 'Robin', avatar: '🧒', color: '#22c55e', role: 'child', ...o });
const robin = member({});
const ev = (title: string, start: string, end: string, o: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: title, title, start, end, allDay: false, calendarId: 'calendar.family', calendarName: 'Family', color: '#fff', ...o,
});

describe('who and what the page is about', () => {
  it('takes children, not parents and not the dog', () => {
    expect(childrenOf([member({ id: 'p', role: 'parent' }), robin, member({ id: 'd', avatar: '🐶' })]).map((m) => m.id)).toEqual(['kid']);
  });
  it('finds childcare by common words, the name, the family’s own words and the child’s calendar', () => {
    const is = (title: string, words: string[] = [], o = {}) => isCare(ev(title, '2027-03-01T09:00', '2027-03-01T17:00', o), robin, words);
    expect(['Nanny', 'Babysitter', 'Daycare closed', 'Robin’s check-up'].map((t) => is(t))).toEqual([true, true, true, true]);
    expect(['Dinner with friends', 'Dog sitter', 'Robinson meeting'].map((t) => is(t))).toEqual([false, false, false]);
    expect([is('Kim 9-5'), is('Kim 9-5', ['kim']), is('Kimono class', ['kim'])]).toEqual([false, true, false]);
    expect(isCare(ev('Music', '', '', { calendarId: 'calendar.kid' }), member({ calendar_entity: 'calendar.kid' }))).toBe(true);
  });
  it('finds to-dos about the child', () => {
    expect(['Buy diapers', 'Shoes for Robin', 'Pay the nanny', 'Call the plumber'].map((t) => isChildTodo(t, robin))).toEqual([true, true, true, false]);
  });
});

describe('childcare days', () => {
  const today = new Date(2027, 2, 1, 12);
  it('puts events on their day, all-day first, over midnight on both, and doubles once', () => {
    const d = careDays([
      ev('Nanny', '2027-03-01T08:30', '2027-03-01T17:00'), ev('Nanny', '2027-03-01T08:30', '2027-03-01T17:00', { calendarId: 'calendar.copy' }),
      ev('Babysitter', '2027-03-02T19:00', '2027-03-03T00:30'),
      ev('Daycare closed', '2027-03-01', '2027-03-02', { allDay: true }),
    ], today);
    expect(d).toHaveLength(7);
    expect(d[0].events.map((e) => `${e.title} ${e.time}`.replace(/\u00a0/g, ' '))).toEqual(['Daycare closed All day', 'Nanny 8:30 AM – 5 PM']);
    expect([d[1].events[0].time, d[2].events[0].time]).toEqual(['from 7\u00a0PM', 'until 12:30\u00a0AM']);
    expect(d[3].events).toEqual([]);
  });
});

describe('the child’s own meals', () => {
  const today = new Date(2027, 2, 1);
  it('sets, replaces, clears, and forgets old days', () => {
    const a = withMeal({ '2026-12-01': { lunch: 'Old' } }, '2027-03-01', 'lunch', ' Pasta ', today);
    expect(a).toEqual({ '2027-03-01': { lunch: 'Pasta' } });
    expect(withMeal(a, '2027-03-01', 'lunch', '', today)).toEqual({});
  });
  it('offers earlier meals first, each once', () => {
    expect(mealIdeas({ '2027-02-01': { lunch: 'Dumplings' }, '2027-02-03': { lunch: 'pasta' }, '2027-02-04': { dinner: 'Fish' } }, 'lunch').slice(0, 3))
      .toEqual(['pasta', 'Dumplings', 'Sandwich']);
  });
});

describe('the page', () => {
  let stored: any;
  let ok: boolean;
  const calls: unknown[][] = [];
  const lists: Record<string, string[]> = { 'todo.tasks': ['Buy diapers', 'Call the plumber'] };
  const hass = {
    states: Object.fromEntries(['todo.tasks', 'todo.shopping_list'].map((id) => [id, { entity_id: id, state: '1', attributes: {}, last_updated: 'x' }])),
    callWS: async (m: any) => ({ items: (lists[m.entity_id] || ['Baby carrots']).map((s) => ({ uid: s, summary: s, status: 'needs_action' })) }),
    callService: async (...a: unknown[]) => { calls.push(a); },
  } as unknown as Hass;
  const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

  beforeEach(() => {
    ok = true; calls.length = 0;
    stored = { sibling: { meals: { '2027-01-01': { lunch: 'Soup' } } } };
    vi.stubGlobal('fetch', vi.fn(async (_url: string, o: RequestInit = {}) => {
      if (o.method === 'PUT' && ok) stored = JSON.parse(String(o.body));
      return { ok: o.method === 'PUT' ? ok : true, status: ok ? 200 : 500, json: async () => structuredClone(stored) };
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('saves a meal for this child only, and never touches the family’s plan', async () => {
    render(<ChildView hass={hass} child={robin} events={[]} />);
    await settle();
    fireEvent.click(screen.getByLabelText('Lunch · Today: nothing planned, add a meal'));
    fireEvent.click(screen.getByText('Sandwich'));
    await settle();
    expect(stored.kid.meals[keyOf(new Date())]).toEqual({ lunch: 'Sandwich' });
    expect(stored.sibling.meals['2027-01-01']).toEqual({ lunch: 'Soup' });
    expect(vi.mocked(fetch).mock.calls.every(([u]) => String(u).endsWith('/beacon-data/penny_children'))).toBe(true);
    expect(screen.getByLabelText('Lunch · Today: Sandwich')).toBeTruthy();
  });
  it('keeps quick changes to two meals, and one made on a phone meanwhile', async () => {
    render(<ChildView hass={hass} child={robin} events={[]} />);
    await settle();
    stored.kid = { meals: { [keyOf(new Date())]: { snack: 'Fruit' } } };
    for (const [slot, meal] of [['Lunch', 'Soup'], ['Dinner', 'Rice and veggies']]) {
      fireEvent.click(screen.getByLabelText(`${slot} · Today: nothing planned, add a meal`));
      fireEvent.click(screen.getByText(meal));
    }
    await settle();
    expect(stored.kid.meals[keyOf(new Date())]).toEqual({ snack: 'Fruit', lunch: 'Soup', dinner: 'Rice and veggies' });
  });
  it('says so when a meal can’t be saved, and takes it back', async () => {
    render(<ChildView hass={hass} child={robin} events={[]} />);
    await settle();
    ok = false;
    fireEvent.click(screen.getByLabelText('Lunch · Today: nothing planned, add a meal'));
    fireEvent.click(screen.getByText('Sandwich'));
    await settle();
    expect(screen.getByRole('status').textContent).toContain('Couldn’t save');
    expect(screen.getByLabelText('Lunch · Today: nothing planned, add a meal')).toBeTruthy();
  });
  it('shows the child’s to-dos without groceries, and ticks them on their own list', async () => {
    render(<ChildView hass={hass} child={robin} events={[]} />);
    await settle();
    expect(screen.queryByText('Call the plumber')).toBeNull();
    expect(screen.queryByText('Baby carrots')).toBeNull();
    fireEvent.click(screen.getByText('Buy diapers'));
    expect(calls[0]).toEqual(['todo', 'update_item', { item: 'Buy diapers', status: 'completed' }, { entity_id: 'todo.tasks' }]);
  });
  it('finds events with the family’s own words once they are saved', async () => {
    const day = keyOf(new Date());
    render(<ChildView hass={hass} child={robin} events={[ev('Kim', `${day}T09:00`, `${day}T17:00`)]} />);
    await settle();
    expect(screen.queryByText('Kim')).toBeNull();
    fireEvent.click(screen.getByText('What to show'));
    fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Kim, ' } });
    fireEvent.click(screen.getByText('Save'));
    await settle();
    expect(screen.getByText('Kim')).toBeTruthy();
    expect(stored.kid.words).toEqual(['Kim']);
  });
});
