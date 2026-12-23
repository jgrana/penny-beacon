import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hass } from './useParentHass';
import { HOLD_MAX, useTapped } from './useTapped';

const L = 'light.x';
const make = (state: string, callService = vi.fn().mockResolvedValue(undefined)) => ({
  states: { [L]: { entity_id: L, state, attributes: {}, last_changed: '', last_updated: '' } }, callService,
}) as unknown as Hass & { callService: ReturnType<typeof vi.fn> };

describe('taps on lights', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = (first: Hass) => {
    const r = renderHook(({ h }) => useTapped(h), { initialProps: { h: first } });
    return { ...r, state: () => r.result.current.states[L].state, tap: () => act(() => { r.result.current.callService('light', 'toggle', {}, { entity_id: L }).catch(() => {}); }) };
  };
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it('shows the new state at once and never flips back when the answer is quick', async () => {
    const t = setup(make('off'));
    t.tap();
    expect(t.state()).toBe('on');
    t.rerender({ h: make('on') });
    expect(t.state()).toBe('on');
    for (let i = 0; i < 20; i++) { await wait(250); expect(t.state()).toBe('on'); }
    // Later changes from elsewhere show straight away.
    t.rerender({ h: make('off') });
    expect(t.state()).toBe('off');
  });
  it('holds through a slow answer, then gives up and shows the truth', async () => {
    const t = setup(make('off'));
    t.tap();
    await wait(6000);
    expect(t.state()).toBe('on');
    await wait(HOLD_MAX - 6000 + 500);
    expect(t.state()).toBe('off');
  });
  it('two quick taps end where the person left it, and ask for exactly that', async () => {
    const h = make('off');
    const t = setup(h);
    t.tap(); t.tap();
    expect(t.state()).toBe('off');
    expect(h.callService.mock.calls.map((c: unknown[]) => c[1])).toEqual(['turn_on', 'turn_off']);
    t.rerender({ h: make('on') }); // late report of the first tap
    expect(t.state()).toBe('off');
    t.rerender({ h: make('off') });
    await wait(2000);
    expect(t.state()).toBe('off');
  });
  it('goes back right away when the call fails', async () => {
    const t = setup(make('off', vi.fn().mockRejectedValue(new Error('no'))));
    t.tap();
    await wait(10);
    expect(t.state()).toBe('off');
  });
  it('leaves offline lights and other services alone', () => {
    const h = make('unavailable');
    const t = setup(h);
    t.tap();
    expect(t.state()).toBe('unavailable');
    act(() => { t.result.current.callService('cover', 'open_cover', {}, { entity_id: 'cover.y' }); });
    expect(h.callService).toHaveBeenLastCalledWith('cover', 'open_cover', {}, { entity_id: 'cover.y' });
  });
});
