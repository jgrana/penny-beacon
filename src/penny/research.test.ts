import { describe, expect, it } from 'vitest';
import { dayName, siteOf, toBlocks, toSpans } from './report';
import { installedState, stepText, type ChangeRow } from './useResearch';
import type { Hass } from './useParentHass';

describe('research reports', () => {
  it('reads headings, lists, tables and paragraphs', () => {
    const b = toBlocks('Intro line\ncontinues.\n\n## **Top** picks\n- One [1]\n- Two\n\n| Seat | Price |\n|---|---:|\n| A | $90 |\n| B | $120 |\n\n1. First\n2. Second');
    expect(b.map((x) => x.kind)).toEqual(['p', 'h', 'ul', 'table', 'ol']);
    expect(b[1]).toEqual({ kind: 'h', text: 'Top picks' });
    expect(b[3]).toEqual({ kind: 'table', head: ['Seat', 'Price'], rows: [['A', '$90'], ['B', '$120']] });
  });
  it('marks bold and source numbers, and leaves everything else as text', () => {
    expect(toSpans('**Safe** seat [1, 3] <b>x</b>')).toEqual([{ t: 'Safe', k: 'b' }, { t: ' seat' }, { t: '1, 3', k: 'ref' }, { t: ' <b>x</b>' }]);
    expect([siteOf('https://www.example.com/a'), siteOf('nope')]).toEqual(['example.com', '']);
  });
  it('names days', () => {
    const now = new Date(2026, 11, 22, 9);
    const d = (n: number) => new Date(2026, 11, 22 - n, 23).toISOString();
    expect([0, 1, 3, 20].map((n) => dayName(d(n), now))).toEqual(['Today', 'Yesterday', 'Saturday', 'December 2']);
    expect(stepText('reading', 9)).toBe('reading 9 pages');
  });
});

it('says which changes are not installed yet', () => {
  const row = (repo: string, version: string, sha: string) => ({ repo: `jgrana/${repo}`, app: '', version, title: '', at: '', sha, url: '' }) as ChangeRow;
  const rows = [row('penny-beacon', 'penny.32', 'aaaaaaa'), row('penny-beacon', 'penny.31', 'bbbbbbb'), row('penny-view-assist', '', 'ccccccc'), row('penny-view-assist', '', 'ddddddd')];
  const hass = { states: {
    'update.penny_beacon_update': { attributes: { installed_version: '1.74.0-penny.31' } }, 'update.penny_view_assist': { attributes: { installed_version: 'ddddddd' } },
  } } as unknown as Hass;
  expect(rows.map((r) => installedState(r, rows, hass))).toEqual(['new', null, 'new', null]);
});
