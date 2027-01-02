/** Penny fork: the thinking behind a parent's own page (PersonView.tsx). Names come from Beacon's family members and config.ts. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { keyOf } from './child';
import { apiBase, getJson } from './RecipesView';

/* ------------------------------------------------------------- what is shown */
export type CardId = 'kids' | 'dog' | 'dinner' | 'grocery' | 'changes';
export const CARDS: { id: CardId; label: string; hint: string }[] = [
  { id: 'kids', label: 'Children today', hint: 'Childcare and meals' },
  { id: 'dog', label: 'Dog walk', hint: 'Today’s walk' },
  { id: 'dinner', label: 'Dinner', hint: 'Tonight and tomorrow' },
  { id: 'grocery', label: 'Groceries', hint: 'How much is on the list' },
  { id: 'changes', label: 'Changes to Penny', hint: 'What waits for a yes' },
];
export const DEFAULT_CARDS: CardId[] = ['kids', 'dog', 'dinner'];

const PATH = '/beacon-data/penny_people';
type Stored = Record<string, { cards?: string[] }>;
const known = (cards: string[] | undefined): CardId[] => (cards ? CARDS.filter((c) => cards.includes(c.id)).map((c) => c.id) : DEFAULT_CARDS);

/** Which cards this person picked, kept on Beacon's server by member id. Null until it has been read. */
export function useCards(id: string) {
  const [cards, setCards] = useState<CardId[] | null>(null);
  const current = useRef(id);
  current.current = id;
  useEffect(() => {
    setCards(null);
    getJson<Stored | null>(PATH).then((all) => { if (current.current === id) setCards(known(all?.[id]?.cards)); })
      .catch(() => { if (current.current === id) setCards(DEFAULT_CARDS); });
  }, [id]);
  /** Reads the file again first: the other person's choice must survive. */
  const save = useCallback(async (next: CardId[]) => {
    const all = (await getJson<Stored | null>(PATH)) || {};
    const res = await fetch(`${apiBase()}${PATH}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...all, [id]: { ...all[id], cards: next } }),
    });
    if (!res.ok) throw new Error(`http_${res.status}`);
    if (current.current === id) setCards(next);
  }, [id]);
  return { cards, save };
}

/* ---------------------------------------------------------------- the calendar */
export interface Plan {
  key: string; title: string; time: string; place?: string;
  /** mine: on their own calendar; family: on the shared one; work: only that they are busy. */
  kind: 'mine' | 'family' | 'work';
  state: 'past' | 'now' | 'next';
  start: Date; end: Date; allDay: boolean; src?: CalendarEvent;
}
export interface PlanDay { key: string; date: Date; plans: Plan[]; work: string | null }

const own = (m: FamilyMember) => [m.calendar_entity, ...(m.additional_calendar_entities || [])].filter((x): x is string => !!x);
export const clock = (d: Date) => d.toLocaleTimeString('en-US', d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' }).replace(/\s/g, '\u00a0');
const isPet = (m: FamilyMember) => /🐶|🐕|🐩|🐱|🐈|🐰|🐹|🐦|🐟|🐠|🐢/u.test(m.avatar || '');
export const petsOf = (members: FamilyMember[]) => members.filter((m) => isPet(m) && own(m).length);

/** The shared calendar: a member with a calendar who is nobody in particular (not one of the people, a child or a pet). */
export const sharedCalendars = (members: FamilyMember[], people: string[]) =>
  members.filter((m) => m.role === 'parent' && !people.includes(m.name) && !isPet(m)).flatMap(own);

/** The next days as this person lives them: their own calendar, the family's, and when they work (never what it is). */
export function planDays(events: CalendarEvent[], me: FamilyMember, shared: string[], busy: string[], now: Date, count = 7): PlanDay[] {
  const mine = new Set(own(me));
  const family = new Set(shared);
  const work = new Set(busy);
  const all = events.filter((e) => mine.has(e.calendarId) || family.has(e.calendarId)).map((e) => ({
    e,
    kind: (work.has(e.calendarId) ? 'work' : mine.has(e.calendarId) ? 'mine' : 'family') as Plan['kind'],
    start: new Date(e.allDay ? `${e.start.slice(0, 10)}T00:00:00` : e.start),
    end: new Date(e.allDay ? `${e.end.slice(0, 10)}T00:00:00` : e.end),
  })).sort((a, b) => Number(b.e.allDay) - Number(a.e.allDay) || +a.start - +b.start || (a.kind === 'mine' ? -1 : 1));
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i + 1);
    const seen = new Set<string>();
    const plans: Plan[] = [];
    for (const { e, kind, start, end } of all) {
      if (!(start < next && (end > date || (+start === +end && start >= date)))) continue;
      const time = e.allDay || (start <= date && end >= next) ? 'All day'
        : start < date ? `until ${clock(end)}` : end > next ? `from ${clock(start)}` : `${clock(start)} – ${clock(end)}`;
      const title = kind === 'work' ? 'Work' : e.title || 'Busy';
      const twice = `${title}|${time}`; // the same event on two calendars
      if (seen.has(twice)) continue;
      seen.add(twice);
      plans.push({
        key: kind === 'work' ? `work|${e.start}` : `${e.calendarId}|${e.id}|${e.start}`, title, time, place: kind === 'work' ? undefined : e.location || undefined, kind, start, end, allDay: e.allDay,
        state: e.allDay ? 'next' : end <= now ? 'past' : start <= now ? 'now' : 'next', src: kind === 'work' ? undefined : e,
      });
    }
    const blocks = plans.filter((p) => p.kind === 'work');
    const from = blocks.length ? new Date(Math.min(...blocks.map((p) => +p.start))) : null;
    const to = blocks.length ? new Date(Math.max(...blocks.map((p) => +p.end))) : null;
    const whole = from && to && from <= date && to >= next;
    return { key: keyOf(date), date, plans, work: !from || !to ? null : whole ? 'Work all day' : `Work ${clock(from < date ? date : from)} – ${clock(to > next ? next : to)}` };
  });
}

/** "in 20 min", "in 3 hours", "tomorrow at 9 AM", "Tuesday at 9 AM". */
export function until(start: Date, now: Date): string {
  const min = Math.round((+start - +now) / 60000);
  if (min < 1) return 'now';
  if (min < 60) return `in ${min} min`;
  const days = Math.round((+new Date(start.getFullYear(), start.getMonth(), start.getDate()) - +new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  if (days === 0) { const h = Math.round(min / 60); return `in ${h} hour${h === 1 ? '' : 's'}`; }
  return `${days === 1 ? 'tomorrow' : start.toLocaleDateString('en-US', { weekday: 'long' })} at ${clock(start)}`;
}

/** The next thing of their own or the family's. Work doesn't count: it has no name here. */
export const nextPlan = (days: PlanDay[]): Plan | null =>
  days.flatMap((d) => d.plans).find((p) => !p.allDay && p.kind !== 'work' && p.state === 'next') || null;

export const greeting = (now: Date) => {
  const h = now.getHours();
  return h < 5 ? 'Hello' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

/* ------------------------------------------------------------------ reminders */
export interface Reminder { uid: string; summary: string; due?: string | null; description?: string | null; status: string }

/** This person's reminders and the ones for both, soonest first. Who they are for is in the description (ha/penny_reminders.yaml). */
export const remindersFor = (items: Reminder[], name: string) => items
  .filter((i) => i.status === 'needs_action' && ['', 'both', name.toLowerCase()].includes((i.description || '').trim().toLowerCase()))
  .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
