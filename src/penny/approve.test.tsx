import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hass } from './useParentHass';
import { Approve } from './Approve';
import { NEAR_MS, nextIn } from './Cameras';
import { deployText, type Pull } from './useResearch';
import { WhatsNewView } from './WhatsNewView';

const pull: Pull = {
  repo: 'jgrana/penny-beacon', app: 'Wall screen', number: 7, title: 'Bigger clock', at: '2026-12-30T00:00:00Z', url: 'https://github.com/jgrana/penny-beacon/pull/7',
  sha: 'abc', text: 'The clock is **bigger**.', pictures: [{ alt: 'The clock', url: 'https://raw.githubusercontent.com/jgrana/penny-beacon/x/1.png' }], files: 2, fits: true, checks: 'ok',
};
function home(over: Partial<Pull> = {}, can = true, state = 'idle') {
  const callWS = vi.fn(async (m: Record<string, unknown>): Promise<any> => {
    if (m.action === 'list') return { pulls: [{ ...pull, ...over }], can_merge: can, auto: true };
    if (m.action === 'merge') { if (m.pin !== '4711') throw { code: 'refused', message: 'That PIN isn’t right.' }; return { merged: true }; }
    return { response: { changes: [], missing: [], requests: [
      { id: '1', request: 'Bigger clock please', at: pull.at, status: 'ready', pull_requests: [{ state: 'ready', title: '', url: pull.url }] },
      { id: '2', request: 'Turned down', at: pull.at, status: 'closed', pull_requests: [] },
      { id: '3', request: 'Purple', at: pull.at, status: 'started', pull_requests: [] }] } };
  });
  return { callWS, states: { 'sensor.penny_deploy': { state, attributes: { app: 'Wall screen', reason: 'a timer is running' }, last_updated: '1' } } } as unknown as Hass & { callWS: typeof callWS };
}
afterEach(cleanup);

describe('approving from the wall', () => {
  it('shows the picture and merges the commit that was shown, with the PIN', async () => {
    const hass = home();
    render(<Approve hass={hass} onWaiting={() => {}} />);
    expect((await screen.findByAltText('The clock')).getAttribute('src')).toBe(pull.pictures[0].url);
    fireEvent.click(screen.getByText('Merge and install'));
    const type = (pin: string) => [...pin].forEach((n) => fireEvent.click(screen.getByRole('button', { name: n })));
    type('123');
    expect((screen.getByRole('button', { name: 'Merge' }) as HTMLButtonElement).disabled).toBe(true);
    type('4');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Merge' })); });
    expect(screen.getByRole('alert').textContent).toContain('isn’t right');
    type('4711');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Merge' })); });
    expect(hass.callWS).toHaveBeenLastCalledWith({ type: 'view_assist/penny_deploy', action: 'merge', repo: pull.repo, number: 7, sha: 'abc', pin: '4711' });
    await waitFor(() => expect(screen.queryByText('Bigger clock')).toBeNull());
  });
  it('does not offer what can’t be merged', async () => {
    render(<Approve hass={home({ checks: 'failed' })} onWaiting={() => {}} />);
    expect(((await screen.findByText('Merge and install')) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(<Approve hass={home({ fits: false })} onWaiting={() => {}} />);
    expect(await screen.findByText(/clashes/)).toBeTruthy();
    cleanup();
    render(<Approve hass={home({}, false)} onWaiting={() => {}} />);
    expect(await screen.findByText(/have to be filled in/)).toBeTruthy();
    expect(screen.queryByText('Merge and install')).toBeNull();
  });
  it('leaves out what was turned down, and what has a card already', async () => {
    render(<WhatsNewView hass={home()} />);
    expect(await screen.findByText('Purple')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Bigger clock please')).toBeNull());
    expect(screen.queryByText('Turned down')).toBeNull();
  });
  it('says why an update waits', () => {
    render(<Approve hass={home({}, true, 'waiting')} onWaiting={() => {}} />);
    expect(screen.getByRole('status').textContent).toContain('a timer is running');
    expect(deployText('idle')).toBeNull();
  });
});

describe('how often the cameras get a new picture', () => {
  const cfg = { nest_refresh_min: 2, door_refresh_min: 2, night_refresh_min: 10 };
  const s = { near: false, held: false, night: false, failed: false };
  it('follows the video while somebody is there and the stream is open', () => {
    expect(nextIn({}, { ...s, near: true, held: true }, cfg)).toBeLessThan(1000);
    expect(nextIn({ door: true }, { ...s, near: true }, cfg)).toBe(15000);
  });
  it('never starts more than 50 streams an hour by itself: Google counts start and stop, and allows 100', () => {
    for (const x of [s, { ...s, near: true }, { ...s, night: true }, { ...s, failed: true }]) expect(3600000 / nextIn({}, x, cfg)).toBeLessThanOrEqual(60);
    expect(3600000 / nextIn({}, s, cfg)).toBeLessThanOrEqual(50);
  });
  it('is slow again after two minutes', () => { expect(NEAR_MS).toBe(120000); });
});
beforeEach(() => vi.restoreAllMocks());
