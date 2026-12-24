/** Penny fork: the words on the Plex screen, without React. */
export interface PlexItem {
  id: string; type: 'movie' | 'show' | 'episode'; title: string; year?: number; minutes?: number; rated?: string; score?: number; added?: number;
  seen: boolean; progress?: number; left_minutes?: number; episodes?: number; left?: number; favorite?: boolean;
  show?: string; show_id?: string; season?: number; episode?: number;
  /** Why the TV may not play this file. Penny never has the server convert it. */
  tv_note?: string;
  poster?: string; still?: string; art?: string; summary?: string; tagline?: string; genres?: string[]; cast?: string[];
  seasons?: { season: number; name: string; episodes: PlexItem[] }[]; next?: PlexItem | null;
}

const left = (m: number) => (m < 60 ? `${m} min left` : `${Math.floor(m / 60)} h ${m % 60} min left`);
const place = (e: PlexItem) => (e.season ? `Season ${e.season}, episode ${e.episode}` : 'Special');

export function cardLine(i: PlexItem): string {
  if (i.type === 'episode') return [place(i), i.left_minutes ? left(i.left_minutes) : ''].filter(Boolean).join(' · ');
  if (i.type === 'show') return i.left && i.left < (i.episodes || 0) ? `${i.left} episode${i.left === 1 ? '' : 's'} left` : `${i.episodes ? `${i.episodes} episode${i.episodes === 1 ? '' : 's'}` : i.year || ''}`;
  return i.left_minutes ? left(i.left_minutes) : [i.year, i.minutes ? `${i.minutes} min` : ''].filter(Boolean).join(' · ');
}

export const episodeLine = (e: PlexItem) => (e.left_minutes ? left(e.left_minutes) : e.minutes ? `${e.minutes} min` : '');

export function playLabel(i: PlexItem): string {
  const what = i.type === 'show' ? i.next : i;
  const go = what?.progress ? 'Continue' : 'Play on the TV';
  return i.type === 'show' && what ? `${what.progress ? 'Continue' : 'Play'} ${what.season ? `season ${what.season}, episode ${what.episode}` : what.title}` : go;
}
