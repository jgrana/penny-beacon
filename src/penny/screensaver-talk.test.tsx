import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ScreenSaver } from '../components/ScreenSaver';
import { pennyBusy } from './config';

const wall = (state: string) => (
  <ScreenSaver enabled dimTimeoutMin={5} screenSaverTimeoutMin={5} mode="clock"
    suppressed={pennyBusy({ 'assist_satellite.penny_assist_satellite': { state } })} />
);
const saver = () => screen.queryByTestId('screensaver-overlay');
const minutes = (n: number) => act(() => { vi.advanceTimersByTime(n * 60_000 + 11_000); });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('talking to Penny keeps the screen saver away, and starts its timer over', () => {
  const { rerender } = render(wall('idle'));
  minutes(4);
  rerender(wall('listening'));
  minutes(3);
  expect(saver()).toBeNull();
  rerender(wall('idle')); // she asked something, and someone is thinking about it
  minutes(4);
  expect(saver()).toBeNull();
  minutes(1);
  expect(saver()).not.toBeNull();
  rerender(wall('listening')); // "Hey Penny" also wakes the screen
  expect(saver()).toBeNull();
});

it('a missing or offline microphone does not hold the screen awake', () => {
  expect([undefined, 'idle', 'unavailable', 'unknown'].map((s) => pennyBusy(s ? { 'assist_satellite.penny_assist_satellite': { state: s } } : undefined)))
    .toEqual([false, false, false, false]);
});
