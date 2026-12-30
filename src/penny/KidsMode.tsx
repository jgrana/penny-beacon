/**
 * Penny fork: kids mode. A page to draw on with your fingers, with a row of Penny's own tricks to play with. While it is on, App.tsx
 * draws only this instead of the dashboard, and it stays on through a reload, so there is nothing to get to.
 * The way out is at the top: hold the button, then tap the numbers written out as words, which takes somebody who can read.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Delete, Eraser, FilePlus2, Lock } from 'lucide-react';
import { TRICK_MS } from './DelightLayer';
import { playDelight, type Trick } from './delight';
import './kids.css';

const KEY = 'penny-kids-mode';
const stored = () => { try { return window.localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** On or off, remembered by this screen. */
export function useKidsMode() {
  const [on, setOn] = useState(stored);
  const set = useCallback((next: boolean) => {
    try { if (next) window.localStorage.setItem(KEY, '1'); else window.localStorage.removeItem(KEY); } catch { /* only until a reload then */ }
    setOn(next);
  }, []);
  return [on, set] as const;
}

const RAINBOW = 'rainbow';
const ERASER = 'eraser';
const COLORS: [string, string][] = [
  ['Rainbow', RAINBOW], ['Red', '#f87171'], ['Orange', '#fb923c'], ['Yellow', '#fde047'], ['Green', '#4ade80'],
  ['Blue', '#60a5fa'], ['Purple', '#c084fc'], ['Pink', '#f9a8d4'], ['White', '#ffffff'],
];
const SIZES: [string, number][] = [['Thin', 12], ['Medium', 28], ['Thick', 60]];
const EFFECTS: { name: string; trick: Trick; icon: string; emoji?: string }[] = [
  { name: 'Bubbles', trick: 'bubbles', icon: '' }, { name: 'Confetti', trick: 'confetti', icon: '🎉' }, { name: 'Whale', trick: 'swim', icon: '🐳' },
  { name: 'Dance', trick: 'dance', icon: '🎵' }, { name: 'Dinosaurs', trick: 'rain', icon: '🦖', emoji: '🦖' }, { name: 'Hearts', trick: 'hearts', icon: '❤️' },
  { name: 'Snow', trick: 'snow', icon: '❄️' }, { name: 'Paws', trick: 'paws', icon: '🐾' },
];

interface Stroke { x: number; y: number; mx: number; my: number }

function Page({ color, size, page }: { color: string; size: number; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const strokes = useRef(new Map<number, Stroke>()).current; // one for each finger
  const hue = useRef(0);

  // The canvas is as big as its place on the screen; when that changes, the picture stays.
  useEffect(() => {
    const c = ref.current;
    if (!c) return undefined;
    const fit = () => {
      const w = c.clientWidth, h = c.clientHeight;
      if (!w || !h || (c.width === w && c.height === h)) return;
      const old = c.width && c.height ? document.createElement('canvas') : null;
      if (old) { old.width = c.width; old.height = c.height; old.getContext('2d')?.drawImage(c, 0, 0); }
      c.width = w; c.height = h;
      if (old) c.getContext('2d')?.drawImage(old, 0, 0);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => {
    const c = ref.current;
    if (page && c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  }, [page]);

  const at = (e: { clientX: number; clientY: number }) => {
    const box = ref.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const line = (s: Stroke, x: number, y: number) => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    hue.current = (hue.current + Math.hypot(x - s.x, y - s.y) * 0.5) % 360;
    g.globalCompositeOperation = color === ERASER ? 'destination-out' : 'source-over';
    g.strokeStyle = color === RAINBOW ? `hsl(${hue.current}, 95%, 66%)` : color === ERASER ? '#000' : color;
    g.lineWidth = color === ERASER ? size * 2 : size;
    g.lineCap = 'round';
    // A curve from the middle of the last bit to the middle of this one, so quick lines are round, not cornered.
    const mx = (s.x + x) / 2, my = (s.y + y) / 2;
    g.beginPath();
    g.moveTo(s.mx, s.my);
    g.quadraticCurveTo(s.x, s.y, mx, my);
    g.stroke();
    Object.assign(s, { x, y, mx, my });
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { x, y } = at(e);
    const s = { x, y, mx: x, my: y };
    strokes.set(e.pointerId, s);
    line(s, x + 0.1, y); // a tap is a dot
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const s = strokes.get(e.pointerId);
    if (!s) return;
    const { x, y } = at(e);
    line(s, x, y);
  };
  const up = (e: PointerEvent<HTMLCanvasElement>) => { strokes.delete(e.pointerId); };

  return <canvas ref={ref} className="km-page" aria-label="Drawing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** Three different numbers, never in counting order: a small child may well tap one, two, three. */
export function gateNumbers(random: () => number = Math.random): number[] {
  const left = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const n = [0, 0, 0].map(() => left.splice(Math.floor(random() * left.length), 1)[0]);
  return n[0] < n[1] && n[1] < n[2] ? n.reverse() : n;
}

export const HOLD_MS = 3000;
const GATE_MS = 20000;

function GrownUps({ onExit }: { onExit: () => void }) {
  const [holding, setHolding] = useState(false);
  const [ask, setAsk] = useState<number[] | null>(null);
  const [typed, setTyped] = useState<number[]>([]);
  useEffect(() => {
    if (!holding) return undefined;
    const id = window.setTimeout(() => { setHolding(false); setTyped([]); setAsk(gateNumbers()); }, HOLD_MS);
    return () => window.clearTimeout(id);
  }, [holding]);
  // Left alone, the question goes away again.
  useEffect(() => {
    if (!ask) return undefined;
    const id = window.setTimeout(() => setAsk(null), GATE_MS);
    return () => window.clearTimeout(id);
  }, [ask, typed]);

  const tap = (n: number) => {
    if (!ask) return;
    const next = [...typed, n];
    if (next.length < ask.length) { setTyped(next); return; }
    if (next.every((v, i) => v === ask[i])) { onExit(); return; }
    setTyped([]);
    setAsk(gateNumbers());
  };
  const stop = () => setHolding(false);
  return (
    <>
      <button type="button" className={`km-exit${holding ? ' holding' : ''}`} onPointerDown={() => setHolding(true)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>
        <i /><Lock size={26} /><span>Grown-ups: hold to leave</span>
      </button>
      {ask && (
        <div className="km-gate">
          <div className="km-gate-card">
            <h2>For grown-ups</h2>
            <p>To leave kids mode, tap <b>{ask.map((n) => WORDS[n]).join(', ')}</b></p>
            <div className="km-dots" aria-hidden="true">{ask.map((_, i) => <i key={i} className={i < typed.length ? 'on' : ''} />)}</div>
            <div className="km-keys">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <button key={n} type="button" onClick={() => tap(n)}>{n}</button>)}
              <button type="button" className="wide" onClick={() => setAsk(null)}>Keep playing</button>
              <button type="button" aria-label="Start over" onClick={() => setTyped([])}><Delete size={34} /></button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function KidsMode({ onExit }: { onExit: () => void }) {
  const [color, setColor] = useState(RAINBOW);
  const [size, setSize] = useState(SIZES[1][1]);
  const [page, setPage] = useState(0);
  // One trick at a time (see DelightLayer), so the others wait, and show it.
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => {
    if (!playing) return undefined;
    const id = window.setTimeout(() => setPlaying(null), TRICK_MS[EFFECTS.find((f) => f.name === playing)!.trick] + 100);
    return () => window.clearTimeout(id);
  }, [playing]);

  return (
    // The dialog role also tells the kiosk that the wall is in use, so its reload waits (web.tsx).
    <div className="km" role="dialog" aria-label="Kids mode" onContextMenu={(e) => e.preventDefault()}>
      <Page color={color} size={size} page={page} />
      <GrownUps onExit={onExit} />
      <div className="km-tools">
        <div className="km-row">
          {COLORS.map(([name, value]) => (
            <button key={value} type="button" className={`km-color${color === value ? ' on' : ''}`} aria-label={name} aria-pressed={color === value} onClick={() => setColor(value)}>
              <i className={value === RAINBOW ? 'rainbow' : ''} style={value === RAINBOW ? undefined : { background: value }} />
            </button>
          ))}
        </div>
        <div className="km-row">
          {SIZES.map(([name, value]) => (
            <button key={value} type="button" className={size === value ? 'on' : ''} aria-label={name} aria-pressed={size === value} onClick={() => setSize(value)}>
              <i className="km-dot" style={{ width: value, height: value }} />
            </button>
          ))}
          <button type="button" className={color === ERASER ? 'on' : ''} aria-label="Eraser" aria-pressed={color === ERASER} onClick={() => setColor(ERASER)}><Eraser size={46} /></button>
          <button type="button" aria-label="New page" onClick={() => setPage((p) => p + 1)}><FilePlus2 size={46} /></button>
        </div>
        <div className="km-row">
          {EFFECTS.map((f) => (
            <button key={f.name} type="button" className={`km-effect${playing === f.name ? ' playing' : ''}`} aria-label={f.name} disabled={!!playing}
              onClick={() => { setPlaying(f.name); playDelight(f.trick, f.emoji); }}>
              {f.icon || <i className="km-bubble" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
