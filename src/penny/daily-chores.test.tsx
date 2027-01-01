import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAILY_KEY, DailyChores, doneOn, withChore } from './DailyChores';
import { PENNY_DEFAULTS } from './config';
import { publishChoreResetTime } from '../api/chore-reset-time';

const chores = PENNY_DEFAULTS.daily_chores;
const button = (name: string) => screen.getByRole('button', { name: new RegExp(name) });
const isDone = (name: string) => button(name).getAttribute('aria-pressed') === 'true';
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('daily chores', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 1, 7, 30));
  });
  afterEach(() => { vi.useRealTimers(); publishChoreResetTime(null); });

  it('only counts what was done on the same day', () => {
    const r = withChore(withChore(null, '2027-01-01', 'a', true), '2027-01-01', 'b', true);
    expect(r).toEqual({ day: '2027-01-01', done: ['a', 'b'] });
    expect(doneOn(r, '2027-01-02')).toEqual([]);
    expect(withChore(r, '2027-01-02', 'b', true)).toEqual({ day: '2027-01-02', done: ['b'] });
  });

  it('ticks each on its own, keeps both after quick taps, and takes one back', async () => {
    render(<DailyChores chores={chores} />);
    await settle();
    fireEvent.click(button('morning'));
    expect([isDone('morning'), isDone('night')]).toEqual([true, false]);
    fireEvent.click(button('night'));
    await settle();
    expect(JSON.parse(localStorage.getItem(DAILY_KEY)!)).toEqual({ day: '2027-01-01', done: ['feed-dog-morning', 'feed-dog-night'] });
    fireEvent.click(button('morning'));
    await settle(60_000);
    expect([isDone('morning'), isDone('night')]).toEqual([false, true]);
  });

  it('shows a tick from another screen', async () => {
    render(<DailyChores chores={chores} />);
    await settle();
    localStorage.setItem(DAILY_KEY, JSON.stringify({ day: '2027-01-01', done: ['feed-dog-night'] }));
    await settle(31_000);
    expect([isDone('morning'), isDone('night')]).toEqual([false, true]);
  });

  it('starts over at midnight, or at the reset time from Settings', async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 23, 50));
    render(<DailyChores chores={chores} />);
    await settle();
    fireEvent.click(button('night'));
    await settle(5 * 60_000);
    expect(isDone('night')).toBe(true);
    await settle(10 * 60_000);
    expect(isDone('night')).toBe(false);
    act(() => publishChoreResetTime('04:00'));
    expect(isDone('night')).toBe(true);
    await settle(4 * 3600_000);
    expect(isDone('night')).toBe(false);
  });
});
