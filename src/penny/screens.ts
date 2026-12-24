/** Penny fork: the thinking behind the Timer, Music and Weather screens. No React here, so it is easy to test. */

/* ---------------------------------------------------------------- timers */
export interface VaTimer { id: string; name?: string; expires: string; original_expiry?: string; created_at?: string; expiry?: { seconds?: number } }
export interface TimerView { id: string; name: string; left: number; frac: number; text: string; ends: string }

export const clock = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export function countdown(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
/** `totals` remembers how long a timer was when first seen, for timers that don't say when they were made. */
export function timerViews(list: VaTimer[] | undefined, now: number, totals: Map<string, number> = new Map()): TimerView[] {
  return (list || []).map((t) => {
    const end = new Date(t.expires).getTime();
    const left = Math.max(0, Math.round((end - now) / 1000));
    const made = t.created_at ? new Date(t.created_at).getTime() : NaN;
    if (!totals.has(t.id)) totals.set(t.id, Math.max(1, Number.isNaN(made) ? left : (end - made) / 1000));
    const name = (t.name || '').trim();
    return {
      id: t.id, name: name ? name[0].toUpperCase() + name.slice(1) : 'Timer', left,
      frac: Math.min(1, left / (totals.get(t.id) || 1)), text: countdown(left), ends: clock(new Date(end)),
    };
  }).filter((t) => !Number.isNaN(t.left)).sort((a, b) => a.left - b.left);
}
/** Words Penny's timers understand. */
export function spokenDuration(seconds: number): string {
  const p = (n: number, u: string) => (n ? `${n} ${u}${n === 1 ? '' : 's'}` : '');
  return [p(Math.floor(seconds / 3600), 'hour'), p(Math.floor((seconds % 3600) / 60), 'minute'), p(seconds % 60, 'second')].filter(Boolean).join(' ');
}
/** Minus and plus for "Other time": minute by minute at first, bigger steps later. */
export function stepMinutes(m: number, dir: 1 | -1): number {
  const from = dir > 0 ? m : m - 1;
  const step = from < 20 ? 1 : from < 60 ? 5 : 15;
  const next = dir > 0 ? (Math.floor(m / step) + 1) * step : (Math.ceil(m / step) - 1) * step;
  return Math.max(1, Math.min(600, next));
}

/* --------------------------------------------------------------- weather */
export interface Hour { datetime: string; condition: string; temperature: number; precipitation?: number; wind_speed?: number }
const WET = /rain|pouring|lightning|hail/;
const SNOW = /snow/;
export const isWet = (h: Hour) => WET.test(h.condition) || SNOW.test(h.condition) || (h.precipitation || 0) >= 0.02;
const about = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric' });

/** US National Weather Service: wind chill when cold, heat index when hot, the temperature itself between. */
export function feelsLike(t: number, wind = 0, humidity = 50): number {
  if (t <= 50 && wind >= 3) return Math.round(35.74 + 0.6215 * t - 35.75 * wind ** 0.16 + 0.4275 * t * wind ** 0.16);
  if (t >= 80) {
    const h = humidity;
    return Math.round(-42.379 + 2.04901523 * t + 10.14333127 * h - 0.22475541 * t * h - 0.00683783 * t * t - 0.05481717 * h * h
      + 0.00122874 * t * t * h + 0.00085282 * t * h * h - 0.00000199 * t * t * h * h);
  }
  return Math.round(t);
}

/** One or two plain sentences: what the sky does and what to put on. `hours` starts at the present hour. */
export function weatherLine(hours: Hour[], feels: number, wind = 0): string {
  const next = hours.slice(0, 14);
  if (!next.length) return '';
  const wetNow = isWet(next[0]);
  const word = next.some((h) => isWet(h) && SNOW.test(h.condition)) ? 'Snow' : 'Rain';
  // Two dry hours in a row before calling it over.
  const dryAt = next.findIndex((h, i) => i > 0 && !isWet(h) && (i + 1 >= next.length || !isWet(next[i + 1])));
  const wetAt = next.findIndex(isWet);
  let sky: string;
  if (wetNow) sky = dryAt > 0 ? `${word} until about ${about(next[dryAt].datetime)}.` : `${word} for the rest of the day.`;
  else if (wetAt > 0) sky = `Dry now, ${word.toLowerCase()} from about ${about(next[wetAt].datetime)}.`;
  else sky = 'Staying dry.';
  const wet = wetNow || (wetAt > 0 && wetAt < 9);
  const carry = !wet ? '' : word === 'Snow' ? ' Boots on.' : wind >= 20 ? ' Too windy for an umbrella: take a raincoat.' : ' Take an umbrella.';
  const wear = feels <= 25 ? 'Heavy coat, hat and gloves.' : feels <= 40 ? 'Winter coat and a hat.' : feels <= 54 ? 'Wear a warm jacket.'
    : feels <= 66 ? (carry.includes('raincoat') ? '' : 'A light jacket is enough.') : feels <= 82 ? 'No jacket needed.' : 'Hot out: keep water close.';
  return `${sky}${carry} ${wear}`.trim();
}
export const inches = (v?: number) => (!v || v < 0.01 ? '' : v < 1 ? v.toFixed(2).replace(/^0/, '') : v.toFixed(1));

/* ----------------------------------------------------------------- music */
export interface Mood { key: string; label: string; query: string; from: string; to: string }
/** Tiles on the Music screen. The query is searched among Spotify's own playlists; Christmas only in season. */
export function moods(now: Date): Mood[] {
  const md = (now.getMonth() + 1) * 100 + now.getDate();
  const xmas = md >= 1125 && md <= 1231;
  return [
    { key: 'liked', label: 'Liked songs', query: '', from: '#7c3aed', to: '#ec4899' },
    { key: 'dinner', label: 'Dinner jazz', query: 'Dinner Jazz', from: '#f59e0b', to: '#b45309' },
    { key: 'kids', label: 'Kids', query: 'Disney Hits', from: '#14b8a6', to: '#0e7490' },
    xmas ? { key: 'xmas', label: 'Christmas', query: 'Christmas Classics', from: '#16a34a', to: '#14532d' }
      : { key: 'happy', label: 'Happy', query: 'Happy Hits', from: '#facc15', to: '#ea580c' },
    { key: 'focus', label: 'Quiet piano', query: 'Peaceful Piano', from: '#38bdf8', to: '#1d4ed8' },
    { key: '90s', label: '90s', query: 'All Out 90s', from: '#d946ef', to: '#4c1d95' },
    { key: 'morning', label: 'Slow morning', query: 'Morning Acoustic', from: '#fb923c', to: '#be185d' },
    { key: 'sleep', label: 'Bedtime', query: 'Baby Sleep', from: '#6366f1', to: '#1e1b4b' },
  ];
}
export interface Playlist { name: string; uri: string; image?: string | null }
/** Only playlists Spotify makes itself (their ids start this way), never a stranger's with the same name. */
export const official = (list: Playlist[]): Playlist | undefined => list.find((p) => /37i9dQZF1D/.test(p.uri));

/** Seconds into the song. Home Assistant reports it now and then; the rest is the clock. */
export function songPosition(a: Record<string, any>, playing: boolean, now: number): number | null {
  if (typeof a.media_position !== 'number' || !a.media_duration) return null;
  const at = a.media_position_updated_at ? new Date(a.media_position_updated_at).getTime() : now;
  return Math.max(0, Math.min(a.media_duration, a.media_position + (playing ? (now - at) / 1000 : 0)));
}
