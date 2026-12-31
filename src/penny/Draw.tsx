/**
 * Penny fork: Draw. A sheet of paper with crayons for small fingers, and the drawings that were made on it.
 *
 * Everything is one tap: no holding, no menus, no questions while drawing. Every drawing saves itself a moment after the last
 * line, so Done, New and a stray tap never cost anything. What touches do is in drawing.ts, the files are kept by
 * lib/penny-drawings.cjs.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Copy, Eraser, FilePlus2, House, Images, Pencil, Plus, Star, Trash2, Undo2 } from 'lucide-react';
import { withDeviceSession } from '../api/device-session';
import { apiBase, getJson, postJson } from './RecipesView';
import { isGhost, Paper, PENCIL, RAINBOW, type Pen as PenKind, type Tool } from './drawing';
import { playDelight, type Trick } from './delight';
import whale from './penny-whale.svg';
import './draw.css';

const API = '/api/penny/drawings';
export interface Drawing { id: string; at: number }
const src = (d: Drawing) => withDeviceSession(`${apiBase()}${API}/${d.id}.jpg?v=${d.at}`);
const newId = () => `d${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const CRAYONS: [string, string][] = [
  ['Rainbow', RAINBOW], ['Red', '#e0342b'], ['Orange', '#f5821f'], ['Yellow', '#fbc91b'], ['Green', '#35a24a'], ['Light blue', '#45b6ea'],
  ['Blue', '#2563eb'], ['Purple', '#8b46c9'], ['Pink', '#f277ad'], ['Brown', '#8a5230'], ['Black', '#2b2b2f'],
];
const SIZES: [string, number][] = [['Thin', 14], ['Medium', 30], ['Thick', 60]];
export const STAMPS = ['⭐', '❤️', '🐶', '🐱', '🦖', '🐳', '🦋', '🌸', '🌈', '☀️', '🚗', '🚀', '🍓', '⚽', '👑', '😀'];
const PENS: [string, PenKind][] = [['Crayons', 'crayon'], ['Markers', 'marker'], ['Pencils', 'pencil']];
const TRICKS: Trick[] = ['bubbles', 'confetti', 'swim', 'hearts', 'snow', 'paws', 'leap', 'roll'];

const SAVE_MS = 2000;
const RESUME_MS = 30 * 60000;
/** The sheet that was on the easel last. Coming back soon goes on with it. */
let easel: { id: string; at: number } | null = null;

export function whenDrawn(at: number, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const then = new Date(at);
  const days = Math.round((day(now) - day(then)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return then.toLocaleDateString('en-US', { weekday: 'long' });
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

const load = (url: string) => new Promise<HTMLImageElement>((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => no(new Error('picture'));
  img.src = url;
});

/** A button that answers when the finger lands: small children press, slide and let go late, which is no click. */
function Tap({ onTap, name, on, className = '', children, disabled }: { onTap: () => void; name: string; on?: boolean; className?: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={name} aria-pressed={on} className={`${className}${on ? ' on' : ''}`} disabled={disabled}
      onTouchStart={onTap} onClick={() => { if (!isGhost()) onTap(); }}>
      {children}
    </button>
  );
}

function Pen({ color, pen }: { color: string; pen: PenKind }) {
  const fill = color === RAINBOW ? 'url(#dw-rainbow)' : color;
  if (pen === 'pencil') return (
    <svg viewBox="0 0 60 150" aria-hidden="true">
      <path d="M30 2 48 50H12z" fill="#efcf9f" />
      <path d="M30 2l7 19q-7 5-14 0z" fill={fill} />
      <path d="M12 50q6-9 12 0 6-9 12 0 6-9 12 0v106H12z" fill={fill} />
      <rect x="12" y="54" width="10" height="100" fill="#fff" opacity=".3" /><rect x="38" y="54" width="10" height="100" fill="#000" opacity=".2" />
    </svg>
  );
  if (pen === 'marker') return (
    <svg viewBox="0 0 60 150" aria-hidden="true">
      <path d="M25 5q5-5 10 0l3 19H22z" fill={fill} />
      <path d="M19 24h22l5 22H14z" fill="#dfe6f2" />
      <rect x="6" y="46" width="48" height="110" rx="8" fill="#fff" />
      <rect x="6" y="46" width="48" height="22" rx="8" fill={fill} /><rect x="6" y="76" width="48" height="80" fill={fill} />
      <rect x="13" y="50" width="8" height="100" rx="4" fill="#fff" opacity=".35" />
    </svg>
  );
  return (
    <svg viewBox="0 0 60 150" aria-hidden="true">
      <path d="M22 6q8-7 16 0l12 40H10z" fill={fill} />
      <rect x="4" y="44" width="52" height="110" rx="7" fill={fill} />
      <rect x="4" y="62" width="52" height="8" fill="#000" opacity=".32" />
      <rect x="4" y="124" width="52" height="8" fill="#000" opacity=".32" />
      <rect x="12" y="46" width="9" height="104" rx="4" fill="#fff" opacity=".28" />
    </svg>
  );
}

type Saved = '' | 'saved' | 'waiting' | 'full';

/** Saves the sheet a moment after the last line, and again until it works. */
function useSaving(paper: { current: Paper | null }) {
  const [state, setState] = useState<Saved>('');
  const id = useRef(newId());
  const dirty = useRef(false);
  const stored = useRef(false); // is there a file of this sheet
  const timer = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const save = useCallback((): string | null => {
    window.clearTimeout(timer.current);
    const p = paper.current;
    if (!p || !dirty.current) return null;
    const mine = id.current;
    const data = p.blank ? null : p.picture();
    dirty.current = false;
    if (!data && !stored.current) return null;
    stored.current = !!data;
    if (data) easel = { id: mine, at: Date.now() };
    else easel = null;
    const send = async (tries: number): Promise<void> => {
      try {
        if (data) await postJson(`${API}/${mine}`, 'POST', { data }); else await postJson(`${API}/${mine}`, 'DELETE');
        if (id.current === mine) setState(data ? 'saved' : '');
      } catch (err) {
        if (err instanceof Error && err.message === 'http_507') { setState('full'); return; }
        if (!data) return;
        setState('waiting');
        // A newer picture of the same sheet makes this one pointless.
        if (tries < 40 && !(id.current === mine && dirty.current)) {
          await new Promise((ok) => { window.setTimeout(ok, Math.min(15000, 2000 * (tries + 1))); });
          await send(tries + 1);
        }
      }
    };
    chain.current = chain.current.then(() => send(0));
    return data;
  }, [paper]);

  const changed = useCallback(() => {
    dirty.current = true;
    const later = () => { timer.current = window.setTimeout(() => { if (paper.current?.drawing) later(); else save(); }, SAVE_MS); };
    window.clearTimeout(timer.current);
    later();
  }, [paper, save]);

  /** Another sheet: a new one, or one that is already kept. */
  const sheet = useCallback((known?: string) => { id.current = known || newId(); stored.current = !!known; dirty.current = false; easel = known ? { id: known, at: Date.now() } : null; setState(''); }, []);
  const settled = useCallback(() => chain.current, []);
  return { state, save, changed, sheet, settled };
}

function Gallery({ settled, onNew, onEdit, onDone }: { settled: () => Promise<unknown>; onNew: () => void; onEdit: (d: Drawing) => void; onDone: () => void }) {
  const [items, setItems] = useState<Drawing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Drawing | null>(null);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState('');
  const copying = useRef(false);
  const read = useCallback(() => {
    setFailed(false);
    getJson<{ items: Drawing[] }>(API).then((r) => setItems(r.items)).catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    // The last lines may still be on their way; don't wait for them forever.
    let on = true;
    void Promise.race([settled(), new Promise((ok) => { window.setTimeout(ok, 2500); })]).then(() => { if (on) read(); });
    return () => { on = false; };
  }, [read, settled]);
  /** Another file with the same picture, first in the list. The one it was made from stays as it is. */
  const copy = (d: Drawing) => {
    if (copying.current) return;
    copying.current = true;
    setNote('');
    postJson(`${API}/${newId()}`, 'POST', { copy: d.id })
      .then(() => { setOpen(null); setNote('Copied. The copy is the first one here.'); read(); })
      .catch((err) => { setOpen(null); if (err instanceof Error && err.message === 'http_507') setNote('No room for more: throw some away first.'); else setFailed(true); })
      .finally(() => { copying.current = false; });
  };
  const remove = (d: Drawing) => {
    postJson(`${API}/${d.id}`, 'DELETE').then(() => {
      if (easel?.id === d.id) easel = null;
      setItems((list) => list && list.filter((x) => x.id !== d.id));
      setOpen(null); setSure(false);
    }).catch(() => { setSure(false); setFailed(true); });
  };
  return (
    <div className="dw-gallery">
      <header>
        <button type="button" className="dw-pill" onClick={onDone}><House size={30} />Done</button>
        <h1>My drawings</h1>
      </header>
      {failed && <p className="dw-note">The drawings can't be reached right now. <button type="button" onClick={read}>Try again</button></p>}
      {note && !failed && <p className="dw-note" role="status">{note}</p>}
      <div className="dw-wall">
        <button type="button" className="dw-card dw-new" onClick={onNew}><i className="pin" /><span className="sheet"><Plus size={90} strokeWidth={3} /><b>New drawing</b></span></button>
        {(items || []).map((d) => (
          <button type="button" key={d.id} className="dw-card" onClick={() => { setNote(''); setOpen(d); }}>
            <i className="pin" /><img className="sheet" src={src(d)} alt={`Drawing, ${whenDrawn(d.at)}`} loading="lazy" decoding="async" /><span className="day">{whenDrawn(d.at)}</span>
          </button>
        ))}
      </div>
      {open && (
        <div className="dw-open" role="dialog" aria-label="Drawing">
          <img src={src(open)} alt="" />
          {sure ? (
            <div className="dw-row"><p>Throw this drawing away for good?</p>
              <button type="button" className="dw-pill" onClick={() => setSure(false)}>Keep it</button>
              <button type="button" className="dw-pill red" onClick={() => remove(open)}><Trash2 size={28} />Throw away</button></div>
          ) : (
            <div className="dw-row">
              <button type="button" className="dw-pill" onClick={() => setOpen(null)}><ArrowLeft size={30} />Back</button>
              <button type="button" className="dw-pill blue" onClick={() => onEdit(open)}><Pencil size={28} />Edit</button>
              <button type="button" className="dw-pill" onClick={() => copy(open)}><Copy size={28} />Make a copy</button>
              <button type="button" className="dw-pill" aria-label="Throw away" onClick={() => setSure(true)}><Trash2 size={28} /></button></div>
          )}
        </div>
      )}
    </div>
  );
}

export function Draw({ onDone }: { onDone: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tips = useRef<HTMLCanvasElement>(null);
  const paper = useRef<Paper | null>(null);
  const { state, save, changed, sheet, settled } = useSaving(paper);
  const [tool, setTool] = useState<Tool>({ kind: 'crayon', color: '#2563eb' });
  const [size, setSize] = useState(30);
  const [pen, setPen] = useState<PenKind>('crayon');
  const [stamp, setStamp] = useState('');
  const [tray, setTray] = useState(false);
  const [undo, setUndo] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [fly, setFly] = useState<{ n: number; data: string } | null>(null);
  const trick = useRef(0);
  const last = useRef('#2563eb'); // the color before the eraser or a stamp

  useEffect(() => {
    const c = canvas.current;
    if (!c) return undefined;
    const p = new Paper(c, tips.current);
    paper.current = p;
    p.fit();
    p.onChange = () => { setUndo(p.canUndo); changed(); };
    const off = p.listen();
    const fit = () => p.fit();
    window.addEventListener('resize', fit);
    const back = easel;
    if (back && Date.now() - back.at < RESUME_MS) {
      load(src({ id: back.id, at: back.at })).then((img) => { if (p.blank && !p.canUndo) { p.start(img); sheet(back.id); } }).catch(() => { /* a clean sheet then */ });
    }
    return () => { save(); off(); window.removeEventListener('resize', fit); paper.current = null; };
  }, [changed, save, sheet]);
  useEffect(() => { if (paper.current) { paper.current.tool = tool; paper.current.size = size; paper.current.pen = pen; } }, [tool, size, pen]);

  const clean = () => { paper.current?.start(); sheet(); setUndo(false); setTray(false); };
  const next = () => {
    if (paper.current?.blank) return;
    const data = save() || paper.current?.picture();
    clean();
    if (data) setFly({ n: Date.now(), data });
  };
  /** On with a drawing that is kept: it is saved in its own place again, and only once something was drawn. */
  const edit = (d: Drawing) => {
    load(src(d)).then((img) => { clean(); paper.current?.start(img); sheet(d.id); setGallery(false); }).catch(() => { /* the gallery stays */ });
  };
  const penColor = tool.kind === 'crayon' ? tool.color : last.current;
  // Whoever switches wants to draw, not to go on stamping.
  const take = (p: PenKind) => { setPen(p); setTool({ kind: 'crayon', color: penColor }); setTray(false); };
  const crayon = (color: string) => { last.current = color; setTool({ kind: 'crayon', color }); setTray(false); };
  const saved = { '': '', saved: 'Saved', waiting: 'Not saved yet, trying again', full: 'No room for more: throw some away' }[state];

  return (
    <div className="dw">
      <svg width="0" height="0" aria-hidden="true"><defs><linearGradient id="dw-rainbow" x1="0" y1="0" x2="0" y2="1">
        {['#e0342b', '#f5821f', '#fbc91b', '#35a24a', '#2563eb', '#8b46c9'].map((c, i) => <stop key={c} offset={0.1 + i * 0.16} stopColor={c} />)}
      </linearGradient></defs></svg>
      <header>
        <button type="button" className="dw-pill" onClick={onDone}><House size={30} />Done</button>
        <span className={`dw-saved ${state}`} role="status">{state === 'saved' && <Check size={24} />}{saved}</span>
        <Tap name="New drawing" className="dw-pill dw-fresh" onTap={next}><FilePlus2 size={30} /><b>New drawing</b></Tap>
        <button type="button" className="dw-pill" onClick={() => { save(); setTray(false); setGallery(true); }}><Images size={30} />My drawings</button>
      </header>
      <div className="dw-paper">
        <canvas ref={canvas} aria-label="Paper to draw on" />
        <canvas ref={tips} className="dw-tips" aria-hidden="true" />
        {tray && (
          <div className="dw-tray">
            {STAMPS.map((s) => <Tap key={s} name={`Stamp ${s}`} on={stamp === s} onTap={() => { setStamp(s); setTool({ kind: 'stamp', stamp: s }); setTray(false); }}>{s}</Tap>)}
          </div>
        )}
      </div>
      <div className="dw-crayons">
        {CRAYONS.map(([name, color]) => (
          <Tap key={name} name={name} on={tool.kind === 'crayon' && tool.color === color} onTap={() => crayon(color)}><Pen color={color} pen={pen} /></Tap>
        ))}
      </div>
      <div className="dw-tools">
        {PENS.map(([name, p]) => <Tap key={p} name={name} className="pens" on={pen === p && tool.kind === 'crayon'} onTap={() => take(p)}><Pen color={penColor} pen={p} /></Tap>)}
        {SIZES.map(([name, s]) => <Tap key={name} name={name} className="sky" on={size === s} onTap={() => setSize(s)}><i style={pen === 'pencil' ? { width: s * PENCIL, height: s * PENCIL } : { width: s, height: s }} /></Tap>)}
        <Tap name="Eraser" className="rose" on={tool.kind === 'eraser'} onTap={() => { setTool({ kind: 'eraser' }); setTray(false); }}><Eraser size={58} /></Tap>
        <Tap name="Stamps" className="sun" on={tool.kind === 'stamp' || tray} onTap={() => setTray((t) => !t)}>{stamp && tool.kind === 'stamp' ? <span className="stamp">{stamp}</span> : <Star size={58} fill="currentColor" />}</Tap>
        <Tap name="Undo" className="mint" disabled={!undo} onTap={() => { paper.current?.undo(); }}><Undo2 size={58} strokeWidth={2.8} /></Tap>
        <Tap name="Penny does a trick" className="deep" onTap={() => { playDelight(TRICKS[trick.current % TRICKS.length]); trick.current += 1; }}><img src={whale} alt="" /></Tap>
      </div>
      {fly && <img key={fly.n} className="dw-fly" src={`data:image/jpeg;base64,${fly.data}`} alt="" onAnimationEnd={() => setFly(null)} />}
      {gallery && <Gallery settled={settled} onNew={() => { clean(); setGallery(false); }} onEdit={edit} onDone={onDone} />}
    </div>
  );
}
