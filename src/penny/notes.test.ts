import { describe, expect, it } from 'vitest';
import { splitNote, toNotes } from './useNotes';

describe('notes', () => {
  it('uses the first line as the title when only text was typed', () => {
    expect(splitNote('', 'Wi-Fi\nguest network')).toEqual({ title: 'Wi-Fi', text: 'guest network' });
    expect(splitNote('Sitter', ' Nap at 1 ')).toEqual({ title: 'Sitter', text: 'Nap at 1' });
    expect(splitNote(' ', ' ')).toEqual({ title: '', text: '' });
  });
  it('keeps all of a long first line in the text', () => {
    const long = 'The plumber comes on Tuesday between nine and eleven to look at the kitchen sink';
    const n = splitNote('', long);
    expect(n.text).toBe(long);
    expect(n.title.length).toBeLessThanOrEqual(41);
  });
  it('leaves out completed items', () => {
    expect(toNotes([{ uid: 'a', summary: 'A' }, { uid: 'b', summary: 'B', status: 'completed' }]).map((n) => n.uid)).toEqual(['a']);
  });
});
