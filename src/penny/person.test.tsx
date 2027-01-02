import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { PENNY_DEFAULTS } from './config';
import { greeting, nextPlan, planDays, remindersFor, sharedCalendars, until } from './person';
import { PersonView } from './PersonView';
import { PennyHome } from './PennyHome';
import type { Hass } from './useParentHass';

const [A, B] = PENNY_DEFAULTS.people.map((p) => p.name);
const NOW = new Date(2027, 2, 1, 10, 30);
const m = (id: string, name: string, o: Partial<FamilyMember> = {}): FamilyMember => ({ id, name, avatar: '🙂', color: '#3b82f6', role: 'parent', ...o });
const me = m('a', A, { calendar_entity: 'calendar.a', additional_calendar_entities: ['calendar.john_busy'] });
const other = m('b', B, { calendar_entity: 'calendar.b' });
const members = [m('f', 'Family', { avatar: '🏠', calendar_entity: 'calendar.f' }), me, other, m('k', 'Robin', { role: 'child', avatar: '🧒' }), m('d', 'Rex', { role: 'child', avatar: '🐶', calendar_entity: 'calendar.dog' })];
const ev = (calendarId: string, title: string, start: string, end: string, o: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: title, title, start, end, allDay: false, calendarId, calendarName: '', color: '#fff', ...o });
const events = [
  ev('calendar.a', 'Gym', '2027-03-01T07:00', '2027-03-01T08:00'), ev('calendar.john_busy', 'Secret merger', '2027-03-01T10:00', '2027-03-01T11:00'),
  ev('calendar.f', 'Dinner out', '2027-03-01T18:00', '2027-03-01T20:00', { location: 'Corner Bistro, 12 Main St' }), ev('calendar.b', 'Her own thing', '2027-03-01T12:00', '2027-03-01T13:00'),
  ev('calendar.dog', 'Rex’s walk', '2027-03-01T12:00', '2027-03-01T14:00'), ev('calendar.f', 'Nanny', '2027-03-01T09:00', '2027-03-01T17:00'),
  ev('calendar.john_busy', 'x', '2027-03-02T09:00', '2027-03-02T10:00'), ev('calendar.john_busy', 'y', '2027-03-02T15:00', '2027-03-02T16:30'),
];
const plan = (who = me) => planDays(events, who, ['calendar.f'], ['calendar.john_busy'], NOW);
const flat = (s: string) => s.replace(/\u00a0/g, ' ');

describe('a person’s days', () => {
  it('takes their own and the family’s calendar, not the other parent’s, and never says what work is', () => {
    expect(plan()[0].plans.map((p) => `${p.title}:${p.kind}:${p.state}`)).toEqual(['Gym:mine:past', 'Nanny:family:now', 'Work:work:now', 'Dinner out:family:next']);
    expect(JSON.stringify(plan().map((d) => d.plans.filter((p) => p.kind === 'work')))).not.toContain('merger');
    expect(plan(other)[0].plans.map((p) => p.title)).toEqual(['Nanny', 'Her own thing', 'Dinner out']);
  });
  it('sums up work on the other days', () => {
    expect(flat(plan()[1].work!)).toBe('Work 9 AM – 4:30 PM');
    expect(plan(other)[1].work).toBeNull();
  });
  it('knows the shared calendar, without the pet or the children', () => {
    expect(sharedCalendars(members, [A, B])).toEqual(['calendar.f']);
  });
  it('says what is next and when', () => {
    expect(nextPlan(plan())!.title).toBe('Dinner out');
    const at = (d: number, h: number, mi = 0) => flat(until(new Date(2027, 2, d, h, mi), NOW));
    expect([at(1, 10, 50), at(1, 18), at(1, 11, 35), at(2, 9), at(3, 9, 15)]).toEqual(['in 20 min', 'in 8 hours', 'in 1 hour', 'tomorrow at 9 AM', 'Wednesday at 9:15 AM']);
    expect([2, 9, 13, 20].map((h) => greeting(new Date(2027, 2, 1, h)))).toEqual(['Hello', 'Good morning', 'Good afternoon', 'Good evening']);
  });
  it('shows somebody only their own reminders and the ones for both', () => {
    const r = (uid: string, description: string, due: string, status = 'needs_action') => ({ uid, summary: uid, description, due, status });
    expect(remindersFor([r('late', A.toLowerCase(), '2027-03-02'), r('hers', B.toLowerCase(), '2027-03-01'), r('ours', 'both', '2027-03-01'), r('over', A.toLowerCase(), '2027-02-01', 'completed')], A).map((x) => x.uid)).toEqual(['ours', 'late']);
  });
});

describe('the page', () => {
  let stored: any;
  const list = (who: string) => PENNY_DEFAULTS.tasks.find((t) => t.member === who)!.entity;
  const hass = () => ({
    states: Object.fromEntries([list(A), list(B), 'todo.reminders', 'todo.shopping_list', 'sensor.penny_deploy'].map((id) => [id, { entity_id: id, state: '3', attributes: {}, last_updated: '1', last_changed: '' }])),
    callWS: async (q: any) => (q.type === 'view_assist/penny_deploy' ? { pulls: [{ url: 'u', title: 'Bigger clock', checks: 'ok' }] }
      : { items: q.entity_id === list(A) ? [{ uid: '1', summary: 'Fix the shelf', status: 'needs_action' }] : q.entity_id === list(B) ? [{ uid: '2', summary: 'Her to-do', status: 'needs_action' }] : q.entity_id === 'todo.reminders' ? [{ uid: 'r', summary: 'Call mom', due: '2027-03-01T15:00:00', description: A.toLowerCase(), status: 'needs_action' }] : [] }),
    callService: vi.fn(async () => undefined), connection: { subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
  }) as unknown as Hass;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    stored = { b: { cards: ['grocery'] } };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { stored = JSON.parse(String(init.body)); return new Response('{}'); }
      if (url.includes('penny_people')) return new Response(JSON.stringify(stored));
      if (url.includes('meal-plan')) return new Response(JSON.stringify({ entries: [{ id: 1, date: '2027-03-01', mealType: 'dinner', title: 'Tacos', text: '', recipe: null }] }));
      return new Response('{}');
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  const show = async (who = me, o = {}) => {
    const fns = { onPerson: vi.fn(), onEventClick: vi.fn(), onOpenChild: vi.fn(), onOpenMeals: vi.fn(), onOpenGrocery: vi.fn(), onOpenWhatsNew: vi.fn() };
    await act(async () => { render(<PersonView hass={hass()} me={who} members={members} events={events} {...fns} {...o} />); });
    return fns;
  };

  it('shows their day, to-dos, reminders and the usual cards, and nobody else’s', async () => {
    const f = await show();
    expect(screen.getByText(`Good morning, ${A}`)).toBeTruthy();
    await screen.findByText('Fix the shelf');
    expect(screen.queryByText('Her to-do')).toBeNull();
    expect(screen.queryByText('Her own thing')).toBeNull();
    await screen.findByText('Call mom');
    await screen.findByText('Tacos');
    expect(within(screen.getByRole('region', { name: 'Rex' })).getByText('Rex’s walk')).toBeTruthy();
    expect(screen.queryByText('Groceries')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Robin' }));
    expect(f.onOpenChild).toHaveBeenCalledWith('k');
    fireEvent.click(within(screen.getByRole('region', { name: 'Today' })).getByText('Dinner out'));
    expect(f.onEventClick).toHaveBeenCalledWith(events[2]);
    fireEvent.click(screen.getByRole('button', { name: B }));
    expect(f.onPerson).toHaveBeenCalledWith('b');
  });
  it('keeps what each of them picked', async () => {
    await show();
    fireEvent.click(screen.getByText('What to show'));
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /Changes to Penny/ })); });
    expect(stored).toEqual({ b: { cards: ['grocery'] }, a: { cards: ['kids', 'dog', 'dinner', 'changes'] } });
    await screen.findByText('Bigger clock');
    cleanup();
    await show(other);
    await waitFor(() => expect(screen.getByText('3 things to buy')).toBeTruthy());
    expect(screen.queryByText('Dinner')).toBeNull();
  });
  it('puts a choice back when it couldn’t be saved', async () => {
    await show();
    fireEvent.click(screen.getByText('What to show'));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /Dinner/ })); });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByRole('switch', { name: /Dinner/ }).getAttribute('aria-checked')).toBe('true');
  });
  it('opens from the face on the dashboard', async () => {
    const onOpenPerson = vi.fn();
    await act(async () => { render(<PennyHome {...({} as any)} hass={hass()} members={members} events={[]} onOpenPerson={onOpenPerson} onOpenChild={() => {}} />); });
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Open ${B}’s page`) }));
    expect(onOpenPerson).toHaveBeenCalledWith('b');
  });
});
