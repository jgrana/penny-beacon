import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { minuteTrick, outfit, playDelight, tapCounter, trickFor, TRICKS } from './delight';
import { DelightLayer } from './DelightLayer';

const at = (s: string) => new Date(s);

describe('what Penny wears', () => {
  it('puts holidays before the hour, and the hour before the weather', () => {
    expect(outfit(at('2026-12-24T23:00'), { state: 'rainy' })).toBe('has-santa');
    expect(outfit(at('2026-10-31T12:00'))).toBe('has-witch');
    expect(outfit(at('2026-06-01T22:00'), { state: 'rainy' })).toBe('is-sleepy');
    expect(outfit(at('2026-06-01T12:00'), { state: 'rainy' })).toBe('is-rainy');
    expect(outfit(at('2026-06-01T12:00'), { state: 'sunny', temperature: 82 })).toBe('is-sunny');
    expect(outfit(at('2027-01-20T12:00'), { state: 'cloudy', temperature: 25 })).toBe('is-chilly');
  });
  it('wears a party hat on a birthday, not on the day of buying the gift', () => {
    expect(outfit(at('2026-06-01T12:00'), undefined, ['Sam’s birthday'])).toBe('has-party');
    expect(outfit(at('2026-06-01T12:00'), undefined, ['Buy birthday gift'])).toBe('');
  });
});

describe('what happens by itself', () => {
  it('only now and then, and never at night', () => {
    expect(minuteTrick(at('2026-06-01T10:00'))?.trick).toBe('peek');
    expect(minuteTrick(at('2026-06-01T10:07'))).toBeNull();
    expect(minuteTrick(at('2026-06-01T23:00'))).toBeNull();
    expect(minuteTrick(at('2026-06-01T11:11'))?.trick).toBe('wish');
    expect(minuteTrick(at('2026-12-24T18:00'))?.trick).toBe('sleigh');
  });
});

describe('tricks', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('counts quick taps only', () => {
    const t = tapCounter(3, 1000);
    expect([t(0), t(300), t(1500), t(1700), t(1900)]).toEqual([false, false, false, false, true]);
  });
  it('picks something for a surprise', () => {
    expect(trickFor('roll')).toBe('roll');
    expect(TRICKS).toContain(trickFor('surprise', at('2026-07-01T12:00'), 0.99));
    expect(trickFor('surprise', at('2026-12-24T12:00'), 0.99)).toBe('sleigh');
  });
  it('draws each one and clears it away', () => {
    const { container } = render(<DelightLayer mood="has-santa" />);
    for (const t of TRICKS) {
      act(() => playDelight(t, '🌮'));
      expect(container.querySelector('.dl-layer'), t).not.toBeNull();
      act(() => { vi.advanceTimersByTime(10001); });
      expect(container.querySelector('.dl-layer'), t).toBeNull();
    }
  });
  it('stays out of the way of an intercom call', () => {
    const { container } = render(<DelightLayer quiet />);
    act(() => playDelight('swim'));
    expect(container.querySelector('.dl-layer')).toBeNull();
  });
});
