import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gateNumbers, HOLD_MS, KidsMode, useKidsMode } from './KidsMode';
import { onDelight } from './delight';

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const exitButton = () => screen.getByRole('button', { name: /grown-ups/i });
const asked = () => screen.getByText(/to leave kids mode/i).querySelector('b')!.textContent!.split(', ').map((w) => WORDS.indexOf(w));
const tap = (n: number) => fireEvent.click(screen.getByRole('button', { name: String(n) }));
const hold = (ms: number) => { fireEvent.pointerDown(exitButton()); act(() => { vi.advanceTimersByTime(ms); }); fireEvent.pointerUp(exitButton()); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); // jsdom can't draw
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('leaving kids mode', () => {
  it('takes a long press and then the numbers written as words', () => {
    const onExit = vi.fn();
    render(<KidsMode onExit={onExit} />);
    hold(HOLD_MS - 100);
    expect(screen.queryByText('For grown-ups')).toBeNull();
    hold(HOLD_MS);
    asked().forEach(tap);
    expect(onExit).toHaveBeenCalledTimes(1);
  });
  it('asks for other numbers after a wrong answer, and goes away when left alone', () => {
    const onExit = vi.fn();
    render(<KidsMode onExit={onExit} />);
    hold(HOLD_MS);
    [1, 2, 3].forEach(tap);
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByText('For grown-ups')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(21000); });
    expect(screen.queryByText('For grown-ups')).toBeNull();
  });
  it('never asks for numbers in counting order', () => {
    expect(gateNumbers(() => 0)).toEqual([3, 2, 1]);
    for (let i = 0; i < 200; i++) { const [a, b, c] = gateNumbers(); expect(a < b && b < c).toBe(false); expect(new Set([a, b, c]).size).toBe(3); }
  });
});

it('stays on through a reload until it is turned off', () => {
  const first = renderHook(() => useKidsMode());
  act(() => first.result.current[1](true));
  first.unmount();
  const second = renderHook(() => useKidsMode());
  expect(second.result.current[0]).toBe(true);
  act(() => second.result.current[1](false));
  expect(renderHook(() => useKidsMode()).result.current[0]).toBe(false);
});

it('plays one effect at a time', () => {
  const seen: string[] = [];
  const off = onDelight((d) => seen.push(d.trick + (d.emoji || '')));
  render(<KidsMode onExit={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Dinosaurs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Snow' }));
  act(() => { vi.advanceTimersByTime(7000); });
  fireEvent.click(screen.getByRole('button', { name: 'Snow' }));
  expect(seen).toEqual(['rain🦖', 'snow']);
  off();
});
