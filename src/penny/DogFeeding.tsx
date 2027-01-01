/**
 * Penny fork: has the dog been fed? Morning and night, each with its own button on top of the to-dos.
 * They are ordinary daily Beacon chores, so they start over every day and count on the leaderboard for whoever fed the dog.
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

export function DogFeeding({ hass, members, people, face }: {
  hass: Hass; members: FamilyMember[]; people: string[]; face: (m: FamilyMember) => ReactNode;
}) {
  const { chores, completionsToday, addChore, completeChore, uncompleteChore, refresh } = useChores();
  const [open, setOpen] = useState<Slot | null>(null);
  // What was just tapped, until the saved chores have been read again.
  const [held, setHeld] = useState<Partial<Record<Slot, ChoreCompletion | null>>>({});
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
  const idOf = (slot: Slot) => findFeeding(chores, slot, dogs)?.id ?? feedingChore(slot).id;
  const saved = (slot: Slot) => completionsToday.filter((c) => c.chore_id === idOf(slot));
  const fedBy = (slot: Slot): ChoreCompletion | undefined => {
    const h = held[slot];
    return h === undefined ? saved(slot)[0] : h ?? undefined;
  };

  const change = async (slot: Slot, now: ChoreCompletion | null, save: () => Promise<void>) => {
    setOpen(null);
    setHeld((h) => ({ ...h, [slot]: now }));
    try { await save(); } catch (e) { console.warn('Penny: feeding', e); }
    window.setTimeout(() => {
      void refresh().catch(() => undefined).then(() => setHeld((h) => { const n = { ...h }; delete n[slot]; return n; }));
    }, HOLD_MS);
  };
  const feed = (slot: Slot, memberId: string) => {
    const id = idOf(slot);
    void change(slot, { chore_id: id, member_id: memberId, completed_at: new Date().toISOString() }, async () => {
      if (!findFeeding(chores, slot, dogs)) await addChore(feedingChore(slot));
      await completeChore(id, memberId, memberId === UNCREDITED_MEMBER_ID ? 'guest' : undefined);
    });
  };
  const undo = (slot: Slot) => {
    const id = idOf(slot);
    void change(slot, null, async () => {
      for (const who of new Set(saved(slot).map((c) => c.member_id))) await uncompleteChore(id, who);
    });
  };

  const person = (id?: string) => members.find((m) => m.id === id);
  const at = (c: ChoreCompletion) => new Date(c.completed_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const who = (m: FamilyMember) => <i className="who" style={{ borderColor: m.color }}>{face(m)}</i>;
  const choices = people.map((n) => members.find((m) => m.name === n)).filter((m): m is FamilyMember => !!m);
  const openEntry = open ? fedBy(open) : undefined;

  return (
    <>
      <div className="ph-feed">
        {SLOTS.map(({ slot, title }) => {
          const entry = fedBy(slot);
          const m = person(entry?.member_id);
          return (
            <button key={slot} type="button" className={entry ? 'fed' : ''} onClick={() => setOpen(slot)}
              aria-label={`Feed the dog, ${slot}: ${entry ? 'done' : 'not done yet'}`}>
              <span className="bx">{entry && <Check size={28} strokeWidth={3.5} />}</span>
              <span className="tx"><b>🐶 {title}</b><small>{entry ? `Fed at ${at(entry)}` : 'Not fed yet'}</small></span>
              {m ? who(m) : slot === 'morning' ? <Sunrise size={30} /> : <Moon size={28} />}
            </button>
          );
        })}
      </div>
      {open && (
        <div className="ph-give" onClick={() => setOpen(null)}>
          <div className="box" role="dialog" aria-label={openEntry ? 'The dog is fed' : 'Who fed the dog?'} onClick={(e) => e.stopPropagation()}>
            <h2>{openEntry ? 'The dog is fed' : 'Who fed the dog?'}</h2>
            <p>{openEntry ? `${open === 'morning' ? 'This morning' : 'Tonight'}${person(openEntry.member_id) ? ` by ${person(openEntry.member_id)!.name}` : ''}, at ${at(openEntry)}`
              : open === 'morning' ? 'Morning meal' : 'Night meal'}</p>
            <div className="opts">
              {openEntry ? (
                <>
                  <button type="button" onClick={() => undo(open)}>Not fed yet</button>
                  <button type="button" className="on" onClick={() => setOpen(null)}>OK</button>
                </>
              ) : (
                <>
                  {choices.map((m) => <button key={m.id} type="button" onClick={() => feed(open, m.id)}>{who(m)}<span>{m.name}</span></button>)}
                  <button type="button" onClick={() => feed(open, UNCREDITED_MEMBER_ID)}><i className="who" style={{ borderColor: '#64748b' }}>👋</i><span>Someone else</span></button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
