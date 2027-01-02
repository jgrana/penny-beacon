/** Penny fork: what the event sheet says about a calendar event. No React, so it can be tested with plain dates. */
import type { CalendarEvent } from '../types';
import { webUrl } from './web';

export type Art = 'party' | 'health' | 'kids' | 'dog' | 'food' | 'travel' | 'sport' | 'show' | 'meeting' | 'home' | 'outdoors' | 'sea';

/** First match wins, so "birthday dinner" is a party and "trip to the dentist" is not a trip. */
const ART: [Art, string][] = [
  ['party', 'birthdays?|bday|party|parties|anniversary|wedding|shower|celebration|graduation'],
  ['dog', 'dogs?|puppy|vet|veterinarian|groom(er|ing)?|walks|walker'],
  ['health', 'doctors?|dr|dentist|dental|teeth|check-?up|physical|pediatric\\w*|hospital|clinic|vaccin\\w*|shots?|therap\\w*|appt|appointment|ortho\\w*|derm\\w*|eye exam'],
  ['kids', 'school|daycare|day care|preschool|nanny|baby-?sit\\w*|sitter|play ?dates?|playgroup|kindergarten|camp|story ?time|tutor\\w*'],
  ['sport', 'gym|yoga|pilates|run|running|race|marathon|workout|tennis|soccer|football|baseball|basketball|hockey|golf|swim\\w*|ski(ing)?|bike|cycling|game|match|practice'],
  ['show', 'concert|movies?|cinema|theat(er|re)|show|museum|ballet|opera|recital|musical|comedy|music|piano|guitar|violin|danc(e|ing)'],
  ['food', 'dinner|lunch|brunch|breakfast|restaurant|reservation|drinks|coffee|bbq|barbecue|supper|happy hour'],
  ['travel', 'flights?|fly|airport|trip|travel|vacation|holiday|hotel|check-?in|check-?out|train|cruise|road ?trip'],
  ['home', 'plumb\\w*|electrician|repairs?|handyman|install\\w*|deliver\\w*|clean(er|ers|ing)|contractor|movers?|moving|paint\\w*|maintenance|inspection|furniture'],
  ['meeting', 'meetings?|calls?|interview|sync|stand-?up|1:1|zoom|conference|review|presentation|work'],
  ['outdoors', 'park|picnic|beach|hike|hiking|walk|zoo|garden\\w*|farm|lake|boat|sail\\w*|playground|fair|market'],
].map(([art, words]) => [art as Art, words]);

/** The picture that goes with an event, from the words in its title, or else in its calendar's name. */
export function artFor(e: Pick<CalendarEvent, 'title' | 'calendarName'>): Art {
  for (const text of [e.title, e.calendarName]) {
    const hit = ART.find(([, words]) => new RegExp(`(^|[^\\p{L}\\p{N}])(${words})(?![\\p{L}\\p{N}])`, 'iu').test(text || ''));
    if (hit) return hit[0];
  }
  return 'sea';
}

const DAY = 86400000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const clock = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const daysBetween = (a: Date, b: Date) => Math.round((+midnight(b) - +midnight(a)) / DAY);

function lasts(ms: number) {
  const min = Math.round(ms / 60000);
  const h = Math.floor(min / 60);
  return [h ? plural(h, 'hour') : '', min % 60 ? `${min % 60} min` : ''].filter(Boolean).join(' ');
}

export interface When { start: Date; end: Date; date: string; time: string; left: string; state: 'now' | 'next' | 'past' }

/** Calendars give all-day events the day after as their end. */
export function whenOf(e: Pick<CalendarEvent, 'start' | 'end' | 'allDay'>, now: Date): When {
  const at = (s: string) => new Date(e.allDay ? `${s.slice(0, 10)}T00:00:00` : s);
  const start = at(e.start);
  const end = at(e.end);
  const lastDay = e.allDay && end > start ? new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1) : end;
  const over = e.allDay ? new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1) : end;
  const long = (d: Date) => d.toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
  const short = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const span = daysBetween(start, lastDay);
  const date = span > 0 && (e.allDay || +end - +start >= DAY) ? `${short(start)} – ${short(lastDay)}` : long(start);

  let time = 'All day';
  if (e.allDay) { if (span > 0) time = `All day · ${plural(span + 1, 'day')}`; }
  else if (+end <= +start) time = clock(start);
  else if (+end - +start >= DAY) time = `${clock(start)} until ${short(end)}, ${clock(end)}`;
  else time = `${clock(start)} – ${clock(end)} · ${lasts(+end - +start)}`;

  const state = now >= over && now > start ? 'past' : now >= start ? 'now' : 'next';
  let left = state === 'past' ? 'Over' : e.allDay ? 'Today' : 'Now';
  if (state === 'now' && !e.allDay && +end - +now < DAY) left = `Now, until ${clock(end)}`;
  if (state === 'next') {
    const days = daysBetween(now, start);
    const min = Math.ceil((+start - +now) / 60000);
    left = days > 1 ? `In ${days} days` : days === 1 ? 'Tomorrow' : min < 60 ? `In ${min} min` : `Today, in ${plural(Math.round(min / 60), 'hour')}`;
  }
  return { start, end, date, time, left, state };
}

const FREQ: Record<string, [string, string]> = {
  DAILY: ['Every day', 'days'], WEEKLY: ['Every week', 'weeks'], MONTHLY: ['Every month', 'months'], YEARLY: ['Every year', 'years'],
};
const DAYS: Record<string, string> = { MO: 'Mon', TU: 'Tue', WE: 'Wed', TH: 'Thu', FR: 'Fri', SA: 'Sat', SU: 'Sun' };

export function repeatText(e: Pick<CalendarEvent, 'rrule' | 'repeats' | 'recurrence'>): string | null {
  const rule = e.rrule || (e.recurrence && e.recurrence !== 'none' ? `FREQ=${e.recurrence.toUpperCase()}` : '');
  const part = (k: string) => new RegExp(`(?:^|[;:])${k}=([^;]+)`, 'i').exec(rule)?.[1];
  const freq = FREQ[(part('FREQ') || '').toUpperCase()];
  if (!freq) return rule || e.repeats ? 'Repeats' : null;
  const n = Number(part('INTERVAL') || 1);
  const days = (part('BYDAY') || '').split(',').map((d) => DAYS[d.trim().toUpperCase()]).filter(Boolean);
  return `${n > 1 ? `Every ${n} ${freq[1]}` : freq[0]}${days.length ? ` on ${days.join(', ')}` : ''}`;
}

export interface Place { name: string; address?: string; url: string; online: boolean }

/** "Name, street, town" from the calendar: the name on its own line, the rest under it. The map is only asked for when somebody taps it. */
export function placeOf(location?: string): Place | null {
  const text = (location || '').trim();
  if (!text) return null;
  const link = webUrl(/https?:\/\/[^\s<>"]+/i.exec(text)?.[0]);
  if (link) return { name: text.replace(/https?:\/\/[^\s<>"]+/i, '').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '') || 'Online', address: new URL(link).hostname.replace(/^www\./, ''), url: link, online: true };
  const [name, ...rest] = text.split(/\s*[\n,]\s*/).filter(Boolean);
  if (!name) return null;
  return {
    name, address: rest.join(', ').replace(/, (USA|United States)$/, '') || undefined, online: false,
    url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text.replace(/\s*\n\s*/g, ', '))}`,
  };
}

/** Google keeps notes as HTML. Only the text and the addresses of links are used, never the HTML itself. */
export function notesText(description?: string): string {
  let text = description || '';
  if (/<\/?[a-z][^>]*>/i.test(text)) {
    const html = text.replace(/<br\s*\/?>|<\/(p|div|li|ul|ol|h\d)>/gi, '$&\n').replace(/<li[^>]*>/gi, '$&• ');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, style').forEach((n) => n.remove());
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      const label = a.textContent?.trim() || '';
      if (webUrl(href) && !label.includes(href)) a.textContent = /^https?:/i.test(label) || !label ? href : `${label} ${href}`;
    });
    text = doc.body.textContent || '';
  }
  return text.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Text cut at its web addresses, so they can be links. */
export function withLinks(text: string): { text: string; url?: string }[] {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/i).filter(Boolean).map((t) => {
    const url = webUrl(t);
    if (!url || !/^https?:/i.test(t)) return { text: t };
    const shown = t.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    return { text: shown.length > 42 ? `${shown.slice(0, 40)}…` : shown, url };
  });
}

/** Home Assistant says what a calendar allows: 1 add, 2 delete, 4 change. Without 4 the app deletes and adds again. Not said: let them try. */
export function canChange(e: Pick<CalendarEvent, 'hasStableId'>, features: unknown): boolean {
  if (e.hasStableId === false) return false;
  return typeof features !== 'number' || (features & 4) !== 0 || (features & 3) === 3;
}
