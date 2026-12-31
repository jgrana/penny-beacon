// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotOnPlex, Requests, type Wanted } from './PlexRequests';
import type { Hass } from './useParentHass';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const FILM: Wanted = { id: 1, kind: 'movie', title: 'Moon Bears', year: 2027, about: 'Bears.', poster: null, status: '', can_request: true };
const SHOW: Wanted = { id: 2, kind: 'series', title: 'Tide Pool', year: 2024, poster: null, status: 'Partly on Plex', can_request: true };
const HERE: Wanted = { id: 3, kind: 'movie', title: 'Already Here', year: 2020, poster: null, status: 'On Plex', can_request: false };

let sent: Record<string, unknown>[];
const house = (answers: Record<string, unknown>) => ({ states: {}, callWS: async (m: { service_data: Record<string, unknown> }) => { sent.push(m.service_data); return { response: answers[m.service_data.action as string] }; } }) as unknown as Hass;
const show = async (el: React.ReactElement) => {
  const box = document.createElement('div');
  document.body.append(box);
  await act(async () => { createRoot(box).render(el); });
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  const tap = async (t: string) => { await act(async () => { [...box.querySelectorAll('button')].find((b) => b.textContent!.includes(t))!.click(); await vi.advanceTimersByTimeAsync(10); }); };
  return { box, tap };
};
beforeEach(() => { sent = []; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

describe('asking for what is not on Plex', () => {
  it('leaves out what is there, and asks for a movie with one more tap', async () => {
    const { box, tap } = await show(<NotOnPlex hass={house({ find: { items: [FILM, SHOW, HERE] }, request: { requested: true, say: 'Asked for it.' } })} query="moon" />);
    expect(box.textContent).toContain('Moon Bears');
    expect(box.textContent).not.toContain('Already Here');
    await tap('Moon Bears');
    expect(sent).toHaveLength(1); // opening it asks for nothing
    await tap('Request');
    expect(sent[1]).toEqual({ action: 'request', id: 1, kind: 'movie' });
    expect(box.querySelector('[role=status]')!.textContent).toBe('Asked for it.');
  });
  it('a series starts with the first season; all of it is a choice', async () => {
    const { tap } = await show(<NotOnPlex hass={house({ find: { items: [SHOW] }, request: { say: 'Asked for it.' } })} query="tide" />);
    await tap('Tide Pool');
    await tap('All seasons');
    expect(sent[1]).toEqual({ action: 'request', id: 2, kind: 'series', seasons: 'all' });
  });
  it('says nothing under the search while Seerr is not connected, and how to connect it on its own tab', async () => {
    const off = { find: { error: 'Seerr isn’t connected to Home Assistant yet.' }, list: { error: 'Seerr isn’t connected to Home Assistant yet.' } };
    expect((await show(<NotOnPlex hass={house(off)} query="moon" />)).box.textContent).toBe('');
    expect((await show(<Requests hass={house(off)} />)).box.textContent).toContain('Add integration, Seerr');
  });
  it('shows what was asked for and how far it is', async () => {
    const { box, tap } = await show(<Requests hass={house({ list: { requests: [{ ...FILM, status: 'On its way', by: 'Ann', asked: '2026-12-30', can_request: undefined }] } })} />);
    expect(box.textContent).toContain('On its way');
    await tap('Moon Bears');
    expect(box.textContent).toContain('Asked for by Ann');
    expect([...box.querySelectorAll('button')].some((b) => b.textContent === 'Request')).toBe(false);
  });
});
