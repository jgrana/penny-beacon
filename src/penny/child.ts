/** Penny fork: the thinking behind the child's own screen. Names come from Beacon's family members, never from this (public) code. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { apiBase, getJson } from './RecipesView';

/** Family members marked as a child in Settings. Pets are in that list too, for their chores: their avatar tells them apart. */
export const childrenOf = (members: FamilyMember[]): FamilyMember[] =>
  members.filter((m) => m.role === 'child' && !/🐶|🐕|🐩|🐱|🐈|🐰|🐹|🐦|🐟|🐠|🐢/u.test(m.avatar || ''));

/** An avatar can be an emoji or the address of a picture. */
export const avatarPhoto = (m: FamilyMember) => (/^(https?:|data:image|\/)/.test(m.avatar || '') ? m.avatar : undefined);

/* -------------------------------------------------- what is about the child */
const CARE = /\b(nanny|nannies|au pair|baby ?-?sit(s|ter|ters|ting)?|day ?-?care|child ?-?care|pre ?-?school|nursery school|playgroup)\b/i;
const TODO = /\b(baby|toddler|kids?|diapers?|pediatric\w*|stroller|crib|car seat)\b/i;

/** Whole words only, so a short name isn't found inside another word. */
export function mentions(text: string, words: string[]): boolean {
  return words.map((w) => w.trim()).filter(Boolean).some((w) =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text));
}

/** `words`: what the family typed in, such as the sitter's first name. */
export const isCare = (e: CalendarEvent, child: FamilyMember, words: string[] = []): boolean =>
  [child.calendar_entity, ...(child.additional_calendar_entities || [])].includes(e.calendarId)
  || CARE.test(e.title || '') || mentions(e.title || '', [child.name, ...words]);

export const isChildTodo = (summary: string, child: FamilyMember, words: string[] = []): boolean =>
  CARE.test(summary) || TODO.test(summary) || mentions(summary, [child.name, ...words]);

export interface CareDay { date: Date; key: string; events: { id: string; title: string; time: string }[] }

export const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** "8:30 AM", never broken over two lines. */
const clock = (d: Date) => d.toLocaleTimeString('en-US', d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' }).replace(/\s/g, '\u00a0');

/** The next days with their childcare, earliest first. An event over midnight shows on both days. */
export function careDays(events: CalendarEvent[], today: Date, count = 7): CareDay[] {
  const all = events.map((e) => ({
    e, s: new Date(e.allDay ? `${e.start.slice(0, 10)}T00:00:00` : e.start), t: new Date(e.allDay ? `${e.end.slice(0, 10)}T00:00:00` : e.end),
  })).sort((a, b) => Number(b.e.allDay) - Number(a.e.allDay) || +a.s - +b.s);
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i + 1);
    const seen = new Set<string>();
    const here = all.filter(({ s, t }) => s < end && (t > date || (+s === +t && s >= date))).map(({ e, s, t }) => ({
      id: `${e.calendarId}|${e.id}`, title: e.title,
      time: e.allDay ? 'All day' : s < date && t > end ? 'All day' : s < date ? `until ${clock(t)}` : t > end ? `from ${clock(s)}` : `${clock(s)} – ${clock(t)}`,
    })).filter((x) => { const k = `${x.title}|${x.time}`; if (seen.has(k)) return false; seen.add(k); return true; }); // the same event on two calendars
    return { date, key: keyOf(date), events: here };
  });
}

/* ------------------------------------------------------ the child's own meals */
export type Slot = 'breakfast' | 'lunch' | 'snack' | 'dinner';
export const SLOTS: { id: Slot; label: string; ideas: string[] }[] = [
  { id: 'breakfast', label: 'Breakfast', ideas: ['Oatmeal', 'Yogurt and fruit', 'Eggs and toast', 'Pancakes'] },
  { id: 'lunch', label: 'Lunch', ideas: ['Pasta', 'Sandwich', 'Soup', 'Leftovers'] },
  { id: 'snack', label: 'Snack', ideas: ['Fruit', 'Cheese and crackers', 'Veggies', 'Smoothie'] },
  { id: 'dinner', label: 'Dinner', ideas: ['Same as the family', 'Pasta', 'Rice and veggies', 'Leftovers'] },
];
export type Meals = Record<string, Partial<Record<Slot, string>>>;
/** Kept on Beacon's server, by member id. */
export interface ChildData { meals: Meals; words: string[] }
type Stored = Record<string, Partial<ChildData>>;

const KEEP_DAYS = 60;

/** Empty text clears the meal. Days older than two months are dropped. */
export function withMeal(meals: Meals, day: string, slot: Slot, text: string, today: Date): Meals {
  const oldest = keyOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - KEEP_DAYS));
  const out: Meals = Object.fromEntries(Object.entries(meals).filter(([d]) => d >= oldest));
  const here = { ...out[day] };
  if (text.trim()) here[slot] = text.trim(); else delete here[slot];
  if (Object.keys(here).length) out[day] = here; else delete out[day];
  return out;
}

/** What to offer with one tap: what the child had for this meal before, newest first, then a few plain ideas. */
export function mealIdeas(meals: Meals, slot: Slot, count = 10): string[] {
  const before = Object.keys(meals).sort().reverse().map((d) => meals[d][slot]).filter((m): m is string => !!m);
  const seen = new Set<string>();
  return [...before, ...SLOTS.find((s) => s.id === slot)!.ideas]
    .filter((m) => { const k = m.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, count);
}

const PATH = '/beacon-data/penny_children';
const REFRESH_MS = 60 * 1000;

/** `data` is null until it has been read. Every change reads the file again first, so a phone and the wall don't undo each other. */
export function useChildData(id: string) {
  const [data, setData] = useState<ChildData | null>(null);
  const [failed, setFailed] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);

  const read = useCallback(async () => {
    const all = (await getJson<Stored | null>(PATH)) || {};
    return { all, mine: { meals: all[id]?.meals || {}, words: all[id]?.words || [] } };
  }, [id]);

  const load = useCallback(async () => {
    try {
      const { mine } = await read();
      setFailed(false);
      if (!waiting.current) setData(mine); // not over a change that is still being saved
    } catch { setFailed(true); }
  }, [read]);

  useEffect(() => {
    setData(null);
    void load();
    const timer = window.setInterval(() => { void load(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  /** Shows at once. Rejects when it couldn't be saved, and shows what the server has again. */
  const change = (edit: (d: ChildData) => ChildData): Promise<void> => {
    setData((d) => (d ? edit(d) : d));
    waiting.current += 1;
    const work = queue.current.then(async () => {
      const { all, mine } = await read();
      const res = await fetch(`${apiBase()}${PATH}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...all, [id]: edit(mine) }),
      });
      if (!res.ok) throw new Error(`http_${res.status}`);
    }).finally(() => { waiting.current -= 1; });
    queue.current = work.catch(() => load());
    return work;
  };

  return { data, failed, change };
}
