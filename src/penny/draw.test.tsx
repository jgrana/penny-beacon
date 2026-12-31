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
import { ahead, follow, Paper, waxHoles } from './drawing';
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
  it('steadies a slow finger and stays close to a fast one', () => {
    expect(follow(0.02, 8)).toBeLessThan(0.25);
    for (const speed of [0.1, 0.5, 1, 3]) {
      let line = 0, finger = 0;
      for (let i = 0; i < 200; i++) { finger += speed * 8; line += (finger - line) * follow(speed, 8); }
      expect(finger - line).toBeLessThan(4);
    }
  });
  it('goes by when the finger was there, not by when a waiting reading arrives', () => {
    const { p } = page();
    p.begin(1, 0, 0, 1000);
    for (let i = 1; i <= 10; i++) p.move(1, i * 8, 0, 1000 + i * 8); // all at once, after a repaint
    const s = (p as unknown as { strokes: Map<number, { vx: number }> }).strokes.get(1)!;
    expect(s.vx).toBeCloseTo(1, 1);
  });
  it('takes the tip back to a finger that rests, and ends where the finger was', () => {
    vi.useFakeTimers();
    const { p } = page();
    p.begin(1, 0, 0, 1000);
    p.move(1, 40, 0, 1010);
    const s = (p as unknown as { strokes: Map<number, { vx: number }> }).strokes.get(1)!;
    expect(s.vx).toBeGreaterThan(0);
    vi.advanceTimersByTime(100);
    expect(s.vx).toBe(0);
    calls = [];
    p.end(1);
    expect(calls.filter((x) => x.startsWith('quadraticCurveTo')).pop()).toBe('quadraticCurveTo(40,0,40,0)');
  });
  it('draws thinner with a pencil', () => {
    const { p } = page();
    p.size = 30; p.begin(1, 5, 5); expect(g.lineWidth).toBe(30); p.end(1);
    p.pen = 'pencil'; p.begin(1, 5, 5); expect(g.lineWidth).toBe(10); p.end(1);
    p.tool = { kind: 'eraser' }; p.begin(1, 5, 5); expect(g.lineWidth).toBe(54); p.end(1);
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
  it('switches between crayons, markers and pencils, and keeps the color through the eraser', async () => {
    const { b } = await show();
    const tap = (n: string) => act(async () => { b(n).dispatchEvent(new Event('touchstart', { bubbles: true })); });
    expect(b('Crayons').className).toContain('on');
    await tap('Green'); await tap('Eraser');
    expect(b('Crayons').className).not.toMatch(/\bon\b/);
    for (const pen of ['Pencils', 'Markers', 'Crayons']) {
      await tap(pen);
      expect(b(pen).className).toMatch(/\bon\b/);
      expect(b('Green').className).toContain('on');
    }
  });
  it('edits a kept drawing in its own place, and copies one', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Image', class { onload = () => {}; set src(_: string) { queueMicrotask(() => this.onload()); } });
    const sent: [string, string][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, o: RequestInit = {}) => { if (o.method) sent.push([`${o.method} ${String(url).split('/drawings/')[1]}`, String(o.body)]); return { ok: true, json: async () => ({ items: [{ id: 'dold-1234', at: 5 }] }) }; }));
    const { box, text } = await show();
    const open = async () => {
      await act(async () => { text('My drawings').click(); await vi.advanceTimersByTimeAsync(10); });
      await act(async () => { (box.querySelector('.dw-card:not(.dw-new)') as HTMLButtonElement).click(); });
    };
    await open();
    await act(async () => { text('Make a copy').click(); await vi.advanceTimersByTimeAsync(10); });
    expect(sent).toHaveLength(1);
    expect(sent[0][0]).not.toContain('dold-1234');
    expect(sent[0][1]).toBe('{"copy":"dold-1234"}');
    expect(box.textContent).toContain('Copied');
    await act(async () => { (box.querySelector('.dw-card:not(.dw-new)') as HTMLButtonElement).click(); });
    await act(async () => { text('Edit').click(); await vi.advanceTimersByTimeAsync(3000); });
    expect(box.querySelector('.dw-gallery')).toBeNull();
    expect(sent).toHaveLength(1); // looking is not changing
    const c = box.querySelector('canvas')!;
    await act(async () => { touch('touchstart', c, [[0, 10, 10]]); touch('touchend', c, [[0, 10, 10]], 0); await vi.advanceTimersByTimeAsync(2100); });
    expect(sent[1][0]).toBe('POST dold-1234');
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
      go: async (method: string, tail = '', data?: string, copy?: string) => {
        const res = { status: 0, body: undefined as unknown, headersSent: false, writeHead(s: number) { res.status = s; }, end(b: unknown) { res.body = b; } };
        await svc.handle({ method, body: JSON.stringify({ data, copy }) }, res, `/api/penny/drawings${tail}`);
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
  it('copies a drawing, the first one stays', async () => {
    const { go, dataDir } = server(2);
    await go('POST', '/dabc-1234', jpeg);
    expect((await go('POST', '/dabc-5678', undefined, 'dabc-1234')).status).toBe(200);
    expect(readdirSync(path.join(dataDir, 'drawings')).sort()).toEqual(['dabc-1234.jpg', 'dabc-5678.jpg']);
    expect((await go('GET', '/dabc-5678.jpg')).body).toEqual((await go('GET', '/dabc-1234.jpg')).body);
    expect((await go('POST', '/dabc-9999', undefined, 'dabc-1234')).status).toBe(507);
    expect((await go('POST', '/dabc-9999', undefined, 'dnot-here')).status).toBe(404);
    expect((await go('POST', '/dabc-9999', undefined, '../beacon-settings')).status).toBe(400);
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
