/**
 * Penny fork: what every screen on the wall shares: the way back to the dashboard, going back by itself,
 * and staying awake while somebody cooks from a recipe.
 */
import { useEffect, useState } from 'react';
import { House } from 'lucide-react';
import { PENNY_DEFAULTS } from './config';
import { browserModId } from './useParentHass';
import './wall.css';

/** The lists on the Lists screen: the same Home Assistant lists as on the dashboard, groceries first. */
const title = (t: string) => (t === 'John' || t === 'Steph' ? `${t}’s to-dos` : t === 'Family' ? 'Family to-dos' : t);
export const FAMILY_LISTS = ['Grocery', 'Family', 'John', 'Steph']
  .flatMap((name) => PENNY_DEFAULTS.tasks.filter((t) => t.title === name))
  .map((t) => ({ id: t.entity, name: title(t.title) }));

export function PennyHomeButton({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" className="penny-home-btn" onClick={onHome}>
      <House size={30} />Home
    </button>
  );
}

/** Screens somebody may be using without touching them. Research goes home on its own once it has been read. */
export const STAY = ['dashboard', 'photos', 'music', 'recipes', 'research', 'timer', 'settings'];
const IDLE_MS = 4 * 60000;

/** The wall goes back to the dashboard after four untouched minutes. Phones and computers stay where they are. */
export function useIdleHome(on: boolean, view: string, goHome: () => void, isWall = browserModId() === 'haos_kiosk') {
  useEffect(() => {
    if (!on || !isWall || STAY.includes(view)) return;
    let timer = window.setTimeout(goHome, IDLE_MS);
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(goHome, IDLE_MS); };
    window.addEventListener('pointerdown', poke, true);
    window.addEventListener('keydown', poke, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', poke, true);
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
