/**
 * Penny fork: the daily chores, in their own row above the to-dos. First the dog's meals, morning and night, then every other
 * daily chore that is on today's chart. The meals are ordinary daily Beacon chores, so they start over every day and count on the leaderboard for whoever fed the dog.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Check, Moon, Sunrise } from 'lucide-react';
import { useChores } from '../hooks/useChores';
import { UNCREDITED_MEMBER_ID, type Chore, type ChoreCompletion, type FamilyMember } from '../types/family';
import type { Hass } from './useParentHass';

type Slot = 'morning' | 'night';
const SLOTS: { slot: Slot; title: string; words: RegExp }[] = [
  { slot: 'morning', title: 'Morning', words: /\b(morning|breakfast|am)\b/i },
  { slot: 'night', title: 'Night', words: /\b(night|evening|dinner|pm)\b/i },
];
const PICK_MS = 30 * 1000;
const HOLD_MS = 1500;
const REFRESH_MS = 5 * 60 * 1000;

/** The chore as it is made the first time somebody taps its button. */
export const feedingChore = (slot: Slot): Chore => ({
  id: `penny-feed-dog-${slot}`, name: `Feed the dog - ${slot}`, assigned_to: [], frequency: 'daily', value_cents: 0, icon: '🐶',
});

/** A feeding chore the family already has (added by hand on the Chores screen, say) is used instead of making a second one. */
export function findFeeding(chores: Chore[], slot: Slot, dogs: string[] = []): Chore | undefined {
  const own = chores.find((c) => c.id === feedingChore(slot).id);
  if (own) return own;
  const { words } = SLOTS.find((s) => s.slot === slot)!;
  const names = ['dog', ...dogs.map((d) => d.toLowerCase())];
  return chores.find((c) => {
    const name = c.name.toLowerCase();
    return c.frequency === 'daily' && /\bfeed/.test(name) && names.some((n) => name.includes(n)) && words.test(name);
  });
}

/** One button: a meal of the dog, or a chore from the Chores screen. */
interface Tile { id: string; title: string; label: string; ask: string; what: string; done: string; slot?: Slot; chore?: Chore }

export function DailyChores({ hass, members, people, face }: {
  hass: Hass; members: FamilyMember[]; people: string[]; face: (m: FamilyMember) => ReactNode;
}) {
  const { chores, chartChores, completionsToday, addChore, completeChore, uncompleteChore, refresh } = useChores();
  const [open, setOpen] = useState<string | null>(null);
  // What was just tapped, until the saved chores have been read again.
  const [held, setHeld] = useState<Record<string, ChoreCompletion[]>>({});
  const conn = hass.connection;

  // Ticked by voice, on the Chores screen of a phone, or by somebody else.
  useEffect(() => {
    let off: (() => void) | null = null;
    let gone = false;
    conn.subscribeEvents(() => { void refresh(); }, 'beacon_chore_completed')
      .then((u) => { if (gone) u(); else off = u; })
      .catch((e) => console.warn('Penny: chores', e));
    const id = window.setInterval(() => { void refresh(); }, REFRESH_MS);
    return () => { gone = true; window.clearInterval(id); off?.(); };
  }, [conn, refresh]);

  useEffect(() => {
    if (!open) return undefined;
    const id = window.setTimeout(() => setOpen(null), PICK_MS);
    return () => window.clearTimeout(id);
  }, [open]);

  const dogs = members.filter((m) => /🐶|🐕|🐩/u.test(m.avatar || '')).map((m) => m.name);
  const meals: Tile[] = SLOTS.map(({ slot, title }) => {
    const chore = findFeeding(chores, slot, dogs);
    return {
      id: chore?.id ?? feedingChore(slot).id, title: `🐶 ${title}`, label: `Feed the dog, ${slot}`, slot, chore,
      ask: 'Who fed the dog?', what: slot === 'morning' ? 'Morning meal' : 'Night meal', done: 'The dog is fed',
    };
  });
  const others: Tile[] = chartChores.filter((c) => c.frequency === 'daily' && !meals.some((m) => m.id === c.id)).map((c) => ({
    id: c.id, title: c.icon ? `${c.icon} ${c.name}` : c.name, label: c.name, ask: 'Who did it?', what: c.name, done: 'Done for today', chore: c,
  }));
  const tiles = [...meals, ...others];

  const entries = (t: Tile) => held[t.id] ?? completionsToday.filter((c) => c.chore_id === t.id);
  const latest = (t: Tile): ChoreCompletion | undefined => { const all = entries(t); return all[all.length - 1]; };
  // A chore for certain people is done when each of them did it. The dog needs feeding only once.
  const waitingFor = (t: Tile) => (t.slot ? [] : (t.chore?.assigned_to ?? []).filter((id) => members.some((m) => m.id === id)))
    .filter((id) => !entries(t).some((c) => c.member_id === id));
  const isDone = (t: Tile) => entries(t).length > 0 && !waitingFor(t).length;

  const change = async (t: Tile, now: ChoreCompletion[], save: () => Promise<void>) => {
    setOpen(null);
    setHeld((h) => ({ ...h, [t.id]: now }));
    try { await save(); } catch (e) { console.warn('Penny: daily chores', e); }
    window.setTimeout(() => {
      void refresh().catch(() => undefined).then(() => setHeld((h) => { const n = { ...h }; delete n[t.id]; return n; }));
    }, HOLD_MS);
  };
  const tick = (t: Tile, memberId: string) => {
    void change(t, [...entries(t), { chore_id: t.id, member_id: memberId, completed_at: new Date().toISOString() }], async () => {
      if (t.slot && !t.chore) await addChore(feedingChore(t.slot));
      await completeChore(t.id, memberId, memberId === UNCREDITED_MEMBER_ID ? 'guest' : undefined);
    });
  };
  const undo = (t: Tile) => {
    const who = new Set(entries(t).map((c) => c.member_id));
    void change(t, [], async () => { for (const id of who) await uncompleteChore(t.id, id); });
  };

  const person = (id?: string) => members.find((m) => m.id === id);
  const at = (c: ChoreCompletion) => new Date(c.completed_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const who = (m: FamilyMember) => <i className="who" style={{ borderColor: m.color }}>{face(m)}</i>;
  const everyone = people.map((n) => members.find((m) => m.name === n)).filter((m): m is FamilyMember => !!m);

  const shown = tiles.find((t) => t.id === open);
  const shownEntry = shown && isDone(shown) ? latest(shown) : undefined;
  const wanted = shown ? waitingFor(shown) : [];
  const choices = wanted.length ? members.filter((m) => wanted.includes(m.id)) : everyone;

  return (
    <div className="ph-card ph-daily">
      <h2>Daily<br />chores</h2>
      <div className="ph-feed">
        {tiles.map((t) => {
          const entry = isDone(t) ? latest(t) : undefined;
          const m = person(entry?.member_id);
          return (
            <button key={t.id} type="button" className={entry ? 'fed' : ''} onClick={() => setOpen(t.id)} aria-label={`${t.label}: ${entry ? 'done' : 'not done yet'}`}>
              <span className="bx">{entry && <Check size={28} strokeWidth={3.5} />}</span>
              <span className="tx"><b className={t.title.length > 15 ? 'long' : ''}>{t.title}</b><small>{t.slot ? (entry ? `Fed at ${at(entry)}` : 'Not fed yet') : entry ? `Done at ${at(entry)}` : 'Not done yet'}</small></span>
              {m ? who(m) : t.slot === 'morning' ? <Sunrise size={30} /> : t.slot ? <Moon size={28} /> : null}
            </button>
          );
        })}
      </div>
      {shown && (
        <div className="ph-give" onClick={() => setOpen(null)}>
          <div className="box" role="dialog" aria-label={shownEntry ? shown.done : shown.ask} onClick={(e) => e.stopPropagation()}>
            <h2>{shownEntry ? shown.done : shown.ask}</h2>
            <p>{!shownEntry ? shown.what
              : `${shown.slot ? (shown.slot === 'morning' ? 'This morning' : 'Tonight') : shown.what}${person(shownEntry.member_id) ? ` by ${person(shownEntry.member_id)!.name}` : ''}, at ${at(shownEntry)}`}</p>
            <div className="opts">
              {shownEntry ? (
                <>
                  <button type="button" onClick={() => undo(shown)}>{shown.slot ? 'Not fed yet' : 'Not done yet'}</button>
                  <button type="button" className="on" onClick={() => setOpen(null)}>OK</button>
                </>
              ) : (
                <>
                  {choices.map((m) => <button key={m.id} type="button" onClick={() => tick(shown, m.id)}>{who(m)}<span>{m.name}</span></button>)}
                  {!wanted.length && <button type="button" onClick={() => tick(shown, UNCREDITED_MEMBER_ID)}><i className="who" style={{ borderColor: '#64748b' }}>👋</i><span>Someone else</span></button>}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
