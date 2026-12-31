// @vitest-environment jsdom
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { createPennyDrawings } from '../../lib/penny-drawings.cjs';
import { Draw, whenDrawn } from './Draw';
import { ahead, Paper, waxHoles } from './drawing';
import { useSteadyTouch } from './web';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let calls: string[] = [];
const g = new Proxy({} as Record<string, unknown>, {
  get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => { calls.push(`${k}(${a.filter((x) => typeof x === 'number').map((n) => Math.round(n as number)).join(',')})`); return null; }),
  set: (t, k: string, v) => { t[k] = v; return true; },
});
beforeEach(() => {
  calls = [];
  HTMLCanvasElement.prototype.getContext = (() => g) as never;
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,/9j/';
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, value: 1000 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, value: 1300 });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

const touch = (type: string, el: Element, points: [number, number, number][], still = points.length) => {
  const e = new Event(type, { bubbles: true, cancelable: true }) as Event & Record<string, unknown>;
  e.changedTouches = points.map(([identifier, clientX, clientY]) => ({ identifier, clientX, clientY }));
  e.touches = { length: still };
  el.dispatchEvent(e);
  return e;
};
const page = () => { const c = document.createElement('canvas'); document.body.append(c); const p = new Paper(c); p.fit(); const off = p.listen(); return { c, p, off }; };

describe('paper', () => {
  it('draws while the finger is still down, from touches alone', () => {
    const { c, p } = page();
    const e = touch('touchstart', c, [[0, 100, 100]]);
    expect(e.defaultPrevented).toBe(true); // or the browser scrolls, or takes a long press for a menu
    calls = [];
    touch('touchmove', c, [[0, 140, 100]]);
    touch('touchmove', c, [[0, 180, 120]]);
    expect(calls.filter((x) => x.startsWith('quadraticCurveTo'))).toHaveLength(2);
    expect(p.drawing).toBe(true);
    expect(p.blank).toBe(false);
  });
  it('keeps the line when the browser cancels the touch, and tells once per go', () => {
    const { c, p } = page();
    const done = vi.fn();
    p.onChange = done;
    touch('touchstart', c, [[0, 10, 10], [1, 500, 500]]);
    touch('touchmove', c, [[0, 60, 10], [1, 560, 500]]);
    touch('touchend', c, [[0, 60, 10]], 1);
    expect(done).not.toHaveBeenCalled();
    touch('touchcancel', c, [[1, 560, 500]], 0);
    expect(done).toHaveBeenCalledTimes(1);
    expect(p.drawing).toBe(false);
    p.undo(); // both fingers were one step
    expect(p.blank).toBe(true);
    expect(p.canUndo).toBe(false);
  });
  it('lets go of a finger whose end never came', () => {
    const { c, p } = page();
    touch('touchstart', c, [[0, 10, 10]]);
    touch('touchstart', c, [[1, 90, 90]]);
    touch('touchend', c, [[1, 90, 90]], 0);
    expect(p.drawing).toBe(false);
  });
  it('ignores the mouse press a browser sends after a touch, but takes a real mouse', () => {
    const { c, p } = page();
    touch('touchstart', c, [[0, 10, 10]]);
    touch('touchend', c, [[0, 10, 10]], 0);
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
    expect(p.drawing).toBe(false);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
    expect(p.drawing).toBe(true);
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(p.drawing).toBe(false);
    vi.restoreAllMocks();
  });
  it('puts the end of the line ahead of the finger, but not far', () => {
    expect(ahead({ x: 100, y: 50, vx: 1, vy: 0 })).toEqual([132, 50]);
    expect(ahead({ x: 0, y: 0, vx: 0, vy: 20 })[1]).toBe(70);
    expect(ahead({ x: 7, y: 8, vx: 0, vy: 0 })).toEqual([7, 8]);
  });
  it('wax has some holes, not many', () => {
    const share = waxHoles(64).filter(Boolean).length / 64 ** 2;
    expect(share).toBeGreaterThan(0.05);
    expect(share).toBeLessThan(0.4);
  });
});

describe('Draw', () => {
  const show = async (onDone = () => {}) => {
    const box = document.createElement('div');
    document.body.append(box);
    const root = createRoot(box);
    await act(async () => root.render(<Draw onDone={onDone} />));
    return { box, root, b: (name: string) => ([...box.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === name) ?? null) as HTMLButtonElement, text: (t: string) => [...box.querySelectorAll('button')].find((x) => x.textContent === t)! };
  };
  it('saves by itself, one file per sheet, and one tap leaves', async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, o: RequestInit = {}) => { sent.push(`${o.method || 'GET'} ${String(url).split('/drawings')[1]}`); return { ok: true, json: async () => ({ items: [] }) }; }));
    const done = vi.fn();
    const { box, root, b, text } = await show(done);
    const c = box.querySelector('canvas')!;
    const line = async () => { await act(async () => { touch('touchstart', c, [[0, 10, 10]]); touch('touchmove', c, [[0, 80, 80]]); touch('touchend', c, [[0, 80, 80]], 0); }); };
    await line();
    expect(sent).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(sent).toHaveLength(1);
    expect(box.textContent).toContain('Saved');
    await line();
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(sent[1]).toBe(sent[0]);
    await act(async () => { b('New drawing').dispatchEvent(new Event('touchstart', { bubbles: true })); });
    await line();
    await act(async () => { text('Done').click(); });
    expect(done).toHaveBeenCalledTimes(1);
    await act(async () => { root.unmount(); await vi.advanceTimersByTimeAsync(10); }); // the last line had no time to save itself
    expect(sent).toHaveLength(3);
    expect(sent[2]).not.toBe(sent[0]);
  });
  it('tries again when saving fails', async () => {
    vi.useFakeTimers();
    let ok = false;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: 500, json: async () => ({}) })));
    const { box } = await show();
    const c = box.querySelector('canvas')!;
    await act(async () => { touch('touchstart', c, [[0, 10, 10]]); touch('touchend', c, [[0, 10, 10]], 0); await vi.advanceTimersByTimeAsync(2100); });
    expect(box.textContent).toContain('Not saved yet');
    ok = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(box.textContent).toContain('Saved');
  });
  it('a touch works a button once, not again with the click that follows', async () => {
    const { b } = await show();
    await act(async () => { b('Stamps').dispatchEvent(new Event('touchstart', { bubbles: true })); b('Stamps').click(); });
    expect(b('Stamp 🐶')).toBeTruthy();
    await act(async () => { b('Stamp 🐶').dispatchEvent(new Event('touchstart', { bubbles: true })); });
    expect(b('Stamp 🐶')).toBeNull();
    expect(b('Stamps').textContent).toBe('🐶');
  });
  it('switches to markers and back, and keeps the color through a stamp', async () => {
    const { b } = await show();
    const tap = (n: string) => act(async () => { b(n).dispatchEvent(new Event('touchstart', { bubbles: true })); });
    await tap('Green'); await tap('Eraser');
    await tap('Switch to markers');
    expect(b('Green').className).toContain('on');
    expect(b('Switch to crayons')).toBeTruthy();
    await tap('Switch to crayons');
    expect(b('Switch to markers')).toBeTruthy();
  });
  it('names the day', () => {
    const now = new Date(2026, 11, 30, 9);
    expect(whenDrawn(+new Date(2026, 11, 30, 1), now)).toBe('Today');
    expect(whenDrawn(+new Date(2026, 11, 29, 23), now)).toBe('Yesterday');
    expect(whenDrawn(+new Date(2026, 11, 26), now)).toBe('Saturday');
    expect(whenDrawn(+new Date(2025, 11, 26), now)).toBe('Dec 26, 2025');
  });
});

describe('steady touch on the wall', () => {
  function Wall() { useSteadyTouch(true, () => [window]); return null; }
  it('stops two fingers and the browser menu, not one finger', async () => {
    const box = document.createElement('div');
    document.body.append(box);
    const root = createRoot(box);
    await act(async () => root.render(<Wall />));
    expect(touch('touchstart', box, [[0, 1, 1]], 1).defaultPrevented).toBe(false);
    expect(touch('touchmove', box, [[0, 1, 1]], 1).defaultPrevented).toBe(false);
    expect(touch('touchstart', box, [[1, 9, 9]], 2).defaultPrevented).toBe(true);
    expect(touch('touchmove', box, [[1, 19, 9]], 2).defaultPrevented).toBe(true);
    touch('touchend', box, [[1, 19, 9]], 1);
    expect(touch('touchmove', box, [[0, 1, 1]], 1).defaultPrevented).toBe(false);
    const menu = new Event('contextmenu', { bubbles: true, cancelable: true });
    box.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    await act(async () => root.unmount());
    expect(touch('touchstart', box, [[1, 9, 9]], 2).defaultPrevented).toBe(false);
  });
});

describe('drawings on the server', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
  const server = (maxCount?: number) => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'draw-'));
    const svc = createPennyDrawings({ dataDir, maxCount, collectBody: async (r: { body?: string }) => Buffer.from(r.body || '') });
    return {
      dataDir,
      go: async (method: string, tail = '', data?: string) => {
        const res = { status: 0, body: undefined as unknown, headersSent: false, writeHead(s: number) { res.status = s; }, end(b: unknown) { res.body = b; } };
        await svc.handle({ method, body: data && JSON.stringify({ data }) }, res, `/api/penny/drawings${tail}`);
        return { status: res.status, body: typeof res.body === 'string' ? JSON.parse(res.body) : res.body };
      },
    };
  };
  it('keeps, replaces, lists and removes', async () => {
    const { go, dataDir } = server();
    expect((await go('GET')).body).toEqual({ items: [] });
    expect((await go('POST', '/dabc-1234', jpeg)).status).toBe(200);
    expect((await go('POST', '/dabc-1234', jpeg)).status).toBe(200);
    expect((await go('GET')).body.items.map((d: { id: string }) => d.id)).toEqual(['dabc-1234']);
    expect(readdirSync(path.join(dataDir, 'drawings'))).toEqual(['dabc-1234.jpg']);
    expect((await go('GET', '/dabc-1234.jpg')).body).toBeInstanceOf(Buffer);
    expect((await go('DELETE', '/dabc-1234')).status).toBe(200);
    expect((await go('GET', '/dabc-1234.jpg')).status).toBe(404);
  });
  it('takes only pictures, only under its own names, and never pushes an old one out', async () => {
    const { go } = server(1);
    expect((await go('POST', '/dabc-1234', Buffer.from('<svg>').toString('base64'))).status).toBe(400);
    expect((await go('GET', '/..%2f..%2fbeacon-settings')).status).toBe(400);
    await go('POST', '/dabc-1234', jpeg);
    expect((await go('POST', '/dabc-9999', jpeg)).status).toBe(507);
    expect((await go('POST', '/dabc-1234', jpeg)).status).toBe(200);
  });
});
