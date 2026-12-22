/** Penny fork: the family memory's data and wording. */
export interface Fact { id: string; about: string; text: string; who: string; source: 'said' | 'noticed' | 'wall' | 'claude'; at: string }
export interface LogEntry { id: string; at: string; op: 'add' | 'change' | 'remove'; before: Fact | null; after: Fact | null; who: string; source: Fact['source']; undone?: boolean }

const name = (who: string) => who && who[0].toUpperCase() + who.slice(1);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** By subject, in the order the subjects were first told; the household first. */
export function groupFacts(facts: Fact[]): [string, Fact[]][] {
  const m = new Map<string, Fact[]>();
  for (const f of facts) m.set(f.about, [...(m.get(f.about) || []), f]);
  return [...m].sort((a, b) => Number(b[0] === 'Household') - Number(a[0] === 'Household'));
}

export function whoText(f: Pick<Fact, 'who' | 'source' | 'at'>): string {
  const how = f.source === 'noticed' ? `Penny noticed${f.who ? ` from ${name(f.who)}` : ''}`
    : f.source === 'wall' ? 'Typed here' : f.source === 'claude' ? 'Added by Claude' : f.who ? `${name(f.who)} said` : 'Someone said';
  return `${how} · ${day(f.at)}`;
}

export function changeText(l: LogEntry): string {
  const what = l.op === 'add' ? `Added “${l.after?.text}”` : l.op === 'remove' ? `Forgot “${l.before?.text}”` : `Changed “${l.before?.text}” to “${l.after?.text}”`;
  return `${what} · ${whoText(l)}`;
}
