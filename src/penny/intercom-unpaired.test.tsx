// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { IntercomCall } from '../components/IntercomCall';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

it('does not dial for calls from an unpaired screen inside Home Assistant', async () => {
  vi.useFakeTimers();
  const dialed = vi.fn();
  vi.stubGlobal('WebSocket', class { constructor(url: string) { dialed(url); } close() {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const run = async () => {
    const box = document.createElement('div');
    const root = createRoot(box);
    await act(async () => { root.render(<IntercomCall />); await vi.advanceTimersByTimeAsync(120_000); });
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => { root.unmount(); });
  };
  window.history.replaceState(null, '', '/api/hassio_ingress/abc/');
  await run();
  expect(dialed).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '/');
  await run();
  expect(dialed).toHaveBeenCalled(); // anywhere else it works as before
});
