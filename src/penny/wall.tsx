/**
 * Penny fork: what every screen on the wall shares: the way back to the dashboard, going back by itself,
 * and staying awake while somebody cooks from a recipe.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { House } from 'lucide-react';
import { PENNY_DEFAULTS } from './config';
import type { CalendarEvent } from '../types';
import { minuteTrick, outfit, playDelight } from './delight';
import { browserModId, type Hass } from './useParentHass';
import './wall.css';

/** Lists is for groceries, Tasks for the to-dos: the same Home Assistant lists as on the dashboard. */
const list = (name: string, label: string) => PENNY_DEFAULTS.tasks.filter((t) => t.title === name).map((t) => ({ id: t.entity, name: label }));
export const GROCERY_LIST = list('Grocery', 'Grocery');
export const TODO_LISTS = [...list('Family', 'Family'), ...list('John', 'John'), ...list('Steph', 'Steph')];

/** The faces Home Assistant knows, by family member's name, for the Chores and Leaderboard screens. */
export function usePhotos(hass: Hass | null): Record<string, string> {
  const pairs = PENNY_DEFAULTS.people.map((p) => [p.name, hass?.states[p.person]?.attributes.entity_picture as string | undefined] as const);
  const key = pairs.map((p) => p.join('=')).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Object.fromEntries(pairs.filter((p): p is readonly [string, string] => !!p[1])), [key]);
}

export function PennyHomeButton({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" className="penny-home-btn" onClick={onHome}>
      <House size={30} />Home
    </button>
  );
}

/** Screens somebody may be using without touching them. Research goes home on its own once it has been read. */
export const STAY = ['dashboard', 'photos', 'music', 'plex', 'recipes', 'research', 'timer', 'settings'];
const IDLE_MS = 4 * 60000;
const DRAW_IDLE_MS = 10 * 60000; // a child looks at a drawing for a while

/** The wall goes back to the dashboard after four untouched minutes. Phones and computers stay where they are. */
export function useIdleHome(on: boolean, view: string, goHome: () => void, isWall = browserModId() === 'haos_kiosk') {
  useEffect(() => {
    if (!on || !isWall || STAY.includes(view)) return;
    const ms = view === 'draw' ? DRAW_IDLE_MS : IDLE_MS;
    let timer = window.setTimeout(goHome, ms);
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(goHome, ms); };
    window.addEventListener('pointerdown', poke, true);
    window.addEventListener('touchstart', poke, true);
    window.addEventListener('keydown', poke, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', poke, true);
      window.removeEventListener('touchstart', poke, true);
      window.removeEventListener('keydown', poke, true);
    };
  }, [on, isWall, view, goHome]);
}

const COOKING_MS = 90 * 60000;

/** Keeps the screen saver away while a recipe is open, for up to an hour and a half after the last touch. */
export function useCooking() {
  const [reading, setReading] = useState(false);
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    if (!reading) { setAwake(false); return; }
    let timer = 0;
    const poke = () => { window.clearTimeout(timer); setAwake(true); timer = window.setTimeout(() => setAwake(false), COOKING_MS); };
    poke();
    window.addEventListener('pointerdown', poke, true);
    return () => { window.clearTimeout(timer); window.removeEventListener('pointerdown', poke, true); };
  }, [reading]);
  return { awake, setReading };
}

/** What Penny wears now, and the little things that happen by themselves on the wall's dashboard. */
export function usePennyDay(hass: Hass | null, events: CalendarEvent[], onDashboard: boolean, isWall = browserModId() === 'haos_kiosk') {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let id = 0;
    const next = () => { id = window.setTimeout(() => { setNow(new Date()); next(); }, 60050 - (Date.now() % 60000)); };
    next();
    return () => window.clearTimeout(id);
  }, []);
  const day = now.toDateString();
  const titles = events.filter((e) => new Date(e.allDay ? `${e.start.slice(0, 10)}T00:00` : e.start).toDateString() === day).map((e) => e.title);
  const titlesRef = useRef(titles);
  titlesRef.current = titles;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; } // not on opening the page
    if (!isWall || !onDashboard || document.querySelector('.modal, [role="dialog"], .intercom-call')) return;
    const d = minuteTrick(now, titlesRef.current);
    if (d) playDelight(d.trick, d.emoji);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
  const w = hass?.states[PENNY_DEFAULTS.weather];
  return outfit(now, w && { state: w.state, temperature: w.attributes.temperature }, titles);
}
