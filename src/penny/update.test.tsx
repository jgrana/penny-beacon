import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Hass } from './useParentHass';
import { UpdateBanner, UpdateSettings, UpdateSheet, type Latest } from './Update';

const up = { repo: 'jgrana/penny-beacon', app: 'Wall screen', version: '1.74.0-penny.60', ready: true, titles: ['Bigger clock'] };
const have = { 'Wall screen': '1.74.0-penny.59', Penny: '2026.7.0-penny.69' };
function pi(state: string, latest: Partial<Latest> = {}, reason = 'a timer is running', at = '1') {
  const callWS = vi.fn(async (_m: Record<string, unknown>): Promise<any> => ({ updates: [up], have, busy: reason, ...latest }));
  const hass = { callWS, states: { 'sensor.penny_deploy': { state, attributes: { app: 'Wall screen', reason }, last_updated: at } } } as unknown as Hass;
  return { hass, callWS };
}
afterEach(() => { cleanup(); delete (window as any).parent.hass; });

describe('the update banner', () => {
  it('is only there when there is something to install', () => {
    for (const s of ['idle', 'building', 'failed']) { const { container } = render(<UpdateBanner hass={pi(s).hass} />); expect(container.querySelector('button')).toBeNull(); cleanup(); }
    render(<UpdateBanner hass={pi('waiting').hass} />);
    expect(screen.getByRole('button').textContent).toMatch(/Update available.*a timer is running.*Install/);
  });
  it('says what is new and what installing now would do, and only installs after the second press', async () => {
    const { hass, callWS } = pi('waiting');
    render(<UpdateBanner hass={hass} />);
    fireEvent.click(screen.getByRole('button'));
    expect(await screen.findByText('Bigger clock')).toBeTruthy();
    expect(screen.getByText(/rings late/)).toBeTruthy();
    expect(callWS.mock.calls.map((c) => c[0].action)).toEqual(['latest']);
    await act(async () => { fireEvent.click(screen.getByText('Install now')); });
    expect(callWS).toHaveBeenLastCalledWith({ type: 'view_assist/penny_deploy', action: 'install' });
    expect(screen.getByRole('status').textContent).toContain('Starting');
  });
});

describe('the window', () => {
  it('says so when there is nothing', async () => {
    render(<UpdateSheet hass={pi('idle', { updates: [], busy: '' }).hass} onClose={() => {}} />);
    expect(await screen.findByText('You have the latest')).toBeTruthy();
    expect(screen.queryByText('Install now')).toBeNull();
  });
  it('does not offer what is still being tested', async () => {
    render(<UpdateSheet hass={pi('building', { updates: [{ ...up, ready: false }] }).hass} onClose={() => {}} />);
    expect(await screen.findByText('Almost ready')).toBeTruthy();
    expect((screen.getByText('Install now') as HTMLButtonElement).disabled).toBe(true);
  });
  it('follows it to the end, and says when it failed', async () => {
    const a = pi('waiting');
    const { rerender } = render(<UpdateSheet hass={a.hass} onClose={() => {}} />);
    const go = await screen.findByText('Install now');
    await act(async () => { fireEvent.click(go); });
    rerender(<UpdateSheet hass={pi('installing', {}, '', '2').hass} onClose={() => {}} />);
    expect(screen.getByRole('status').textContent).toContain('Installing');
    rerender(<UpdateSheet hass={pi('failed', {}, 'x', '3').hass} onClose={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toContain('didn’t install');
    rerender(<UpdateSheet hass={pi('idle', { updates: [], busy: '' }, '', '4').hass} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText('You have the latest')).toBeTruthy());
  });
  it('says when nobody answers', async () => {
    const { hass, callWS } = pi('idle');
    callWS.mockRejectedValue({ code: 'invalid_format', message: 'value must be one of' });
    render(<UpdateSheet hass={hass} onClose={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toContain('didn’t answer');
  });
});

describe('Settings', () => {
  it('shows nothing outside Home Assistant', () => {
    const { container } = render(<UpdateSettings />);
    expect(container.innerHTML).toBe('');
  });
});
