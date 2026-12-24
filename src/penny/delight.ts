/**
 * Penny fork: what makes the wall smile. Everything here is short, silent and drawn with transforms,
 * because it runs on a Raspberry Pi. `playDelight` can be called from anywhere; DelightLayer draws it.
 */
export const TRICKS = ['peek', 'swim', 'leap', 'roll', 'bubbles', 'snow', 'confetti', 'sleigh', 'paws', 'wish', 'hearts', 'dance', 'rain'] as const;
export type Trick = (typeof TRICKS)[number];
export interface Delight { trick: Trick; emoji?: string }

const EVENT = 'penny-delight';

export function playDelight(trick: Trick, emoji?: string) {
  window.dispatchEvent(new CustomEvent<Delight>(EVENT, { detail: { trick, emoji } }));
}
export function onDelight(cb: (d: Delight) => void) {
  const h = (e: Event) => cb((e as CustomEvent<Delight>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** A trick asked for by voice; "surprise" and anything unknown pick one that fits the day. */
export function trickFor(name: string | undefined, now = new Date(), pick = Math.random()): Trick {
  const n = (name || '').toLowerCase().trim();
  if ((TRICKS as readonly string[]).includes(n)) return n as Trick;
  const pool: Trick[] = ['swim', 'leap', 'roll', 'bubbles', 'dance'];
  if (now.getMonth() === 11 || now.getMonth() < 2) pool.push('snow');
  if (isSantaTime(now)) pool.push('sleigh');
  return pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))];
}

const md = (d: Date) => (d.getMonth() + 1) * 100 + d.getDate();
export const isSantaTime = (d: Date) => md(d) >= 1201 && md(d) <= 1226;
const isBirthday = (titles: string[]) => titles.some((t) => /\b(birthday|b-?day)\b/i.test(t) && !/(gift|present|party for|buy|order|plan)/i.test(t));

/** Classes for the whale: a holiday hat first, then the hour, then the weather outside. */
export function outfit(now: Date, weather?: { state: string; temperature?: number }, todayTitles: string[] = []): string {
  const d = md(now);
  if (isBirthday(todayTitles) || d === 1231 || d === 101) return 'has-party';
  if (isSantaTime(now)) return 'has-santa';
  if (d >= 1024 && d <= 1031) return 'has-witch';
  if (d === 317) return 'has-lucky';
  const h = now.getHours();
  if (h >= 21 || h < 6) return 'is-sleepy';
  const s = weather?.state || '';
  const t = weather?.temperature;
  if (/rain|pouring|lightning/.test(s)) return 'is-rainy';
  if (/snow|hail/.test(s) || (t !== undefined && t <= 34)) return 'is-chilly';
  if (s === 'sunny' && t !== undefined && t >= 70) return 'is-sunny';
  return '';
}

/** What happens by itself at this minute, if anything. Called once a minute, on the dashboard, in the daytime. */
export function minuteTrick(now: Date, todayTitles: string[] = []): Delight | null {
  const h = now.getHours();
  const m = now.getMinutes();
  if (h < 7 || h >= 21) return null;
  if (h === 11 && m === 11) return { trick: 'wish' };
  if (h === 15 && m === 14) return { trick: 'rain', emoji: '🥧' };
  if (m !== 0) return null;
  if (isBirthday(todayTitles)) return { trick: 'confetti' };
  if (md(now) === 1224 && h >= 16) return { trick: 'sleigh' };
  if (md(now) === 214) return { trick: 'hearts' };
  return { trick: h === 12 ? 'swim' : 'peek' };
}

/** Counts quick taps on one thing: true on the nth within `ms`. */
export function tapCounter(n: number, ms = 2500) {
  let taps: number[] = [];
  return (now = Date.now()) => {
    taps = [...taps.filter((t) => now - t < ms), now];
    if (taps.length < n) return false;
    taps = [];
    return true;
  };
}
