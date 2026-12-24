import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hourOffset } from '../components/WeekCalendar';
import { FAMILY_LISTS, useCooking, useIdleHome } from './wall';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the wall between screens', () => {
  it('goes back to the dashboard after four untouched minutes', () => {
    const home = vi.fn();
    renderHook(() => useIdleHome(true, 'weather', home, true));
    vi.advanceTimersByTime(3 * 60000);
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(3 * 60000);
    expect(home).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60001);
    expect(home).toHaveBeenCalledTimes(1);
  });
  it('stays on a recipe, and on any screen of a phone', () => {
    const home = vi.fn();
    renderHook(() => useIdleHome(true, 'recipes', home, true));
    renderHook(() => useIdleHome(true, 'weather', home, false));
    vi.advanceTimersByTime(60 * 60000);
    expect(home).not.toHaveBeenCalled();
  });
  it('keeps the screen saver away from an open recipe, but not forever', () => {
    const { result } = renderHook(() => useCooking());
    expect(result.current.awake).toBe(false);
    act(() => result.current.setReading(true));
    expect(result.current.awake).toBe(true);
    act(() => { vi.advanceTimersByTime(91 * 60000); });
    expect(result.current.awake).toBe(false);
  });
});

describe('what the screens show', () => {
  it('offers the family lists, groceries first', () => {
    expect(FAMILY_LISTS.map((l) => l.id)).toEqual(['todo.shopping_list', 'todo.tasks', 'todo.john_tasks', 'todo.steph_tasks']);
  });
  it('places calendar events by the same hour height as the grid lines', () => {
    expect(hourOffset(5)).toBe('calc(5 * var(--hour-height))');
  });
});
