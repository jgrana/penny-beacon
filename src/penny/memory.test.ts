import { describe, expect, it } from 'vitest';
import { changeText, groupFacts, whoText, type Fact } from './memory';

const f = (id: string, about: string, x: Partial<Fact> = {}): Fact => ({ id, about, text: `${about} fact`, who: '', source: 'said', at: '2026-12-22T12:00:00-05:00', ...x });

describe('family memory', () => {
  it('groups by subject with the household first', () => {
    expect(groupFacts([f('m1', 'Rex'), f('m2', 'Household'), f('m3', 'Rex')]).map(([a, r]) => [a, r.length])).toEqual([['Household', 1], ['Rex', 2]]);
  });
  it('says where a fact came from', () => {
    expect(whoText(f('m1', 'Rex', { who: 'sam' }))).toBe('Sam said · Dec 22');
    expect(whoText(f('m1', 'Rex', { who: 'sam', source: 'noticed' }))).toBe('Penny noticed from Sam · Dec 22');
    expect(whoText(f('m1', 'Rex'))).toBe('Someone said · Dec 22');
  });
  it('describes changes', () => {
    const l = { id: 'a', at: '2026-12-22T12:00:00-05:00', who: '', source: 'wall' as const };
    expect(changeText({ ...l, op: 'remove', before: f('m1', 'Rex'), after: null })).toBe('Forgot “Rex fact” · Typed here · Dec 22');
    expect(changeText({ ...l, op: 'change', before: f('m1', 'Rex'), after: f('m1', 'Rex', { text: 'new' }) })).toContain('to “new”');
  });
});
