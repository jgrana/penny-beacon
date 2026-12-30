/** Penny fork: draws the tricks from delight.ts over the page. Nothing here can be touched or gets in the way. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { WHALE_SVG } from './delight-whale';
import { onDelight, type Delight, type Trick } from './delight';
import './delight-whale.css';
import './delight.css';

let copies = 0;
/** Penny herself, alive. `mood` takes the classes from build_whale.py plus has-santa, has-party, has-witch, has-lucky. */
export function PennyWhale({ mood = '', className = '' }: { mood?: string; className?: string }) {
  // Gradient ids must differ per copy, or hiding one copy takes the color from the others.
  const id = useRef(`pw${++copies}x`).current;
  const html = useMemo(() => WHALE_SVG.replace(/pbx/g, id).replace('class="whale"', `class="whale ${mood}"`), [id, mood]);
  return <span className={`penny-whale ${className}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
}

export const TRICK_MS: Record<Trick, number> = {
  peek: 5200, swim: 9000, leap: 3200, roll: 3400, bubbles: 7000, snow: 10000, confetti: 5000, sleigh: 9500, paws: 5200, wish: 6500, hearts: 6500,
  dance: 6000, rain: 6500,
};
const COLORS = ['#60a5fa', '#fbbf24', '#f472b6', '#34d399', '#a78bfa', '#fb7185'];
const HOLIDAY = ['peek', 'swim', 'leap', 'roll', 'dance'];

/** Falling or rising bits, laid out once so a re-render doesn't move them. */
function Bits({ kind, n, text }: { kind: string; n: number; text?: string[] }) {
  const bits = useMemo(() => Array.from({ length: n }, (_, i) => ({
    left: (i * 61.8 + Math.random() * 12) % 100, delay: Math.random() * 2.6, dur: 3.2 + Math.random() * 2.2, size: 0.7 + Math.random() * 0.8,
    drift: Math.round(Math.random() * 160 - 80), color: COLORS[i % COLORS.length], t: text?.[i % text.length],
  })), [n, text]);
  return (
    <>
      {bits.map((b, i) => (
        <i key={i} className={`dl-bit ${kind}`} style={{
          left: `${b.left}%`, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`, ['--s' as string]: b.size, ['--dx' as string]: `${b.drift}px`,
          ...(kind === 'confetti' ? { background: b.color } : {}),
        }}>{b.t}</i>
      ))}
    </>
  );
}

const FLAKES = ['❄︎', '❅', '•'];
const NOTES = ['♪', '♫', '♬'];
const HEARTS = ['❤️', '💙', '💛'];

function Sleigh() {
  return (
    <svg className="dl-sleigh-svg" viewBox="0 0 200 130" aria-hidden="true">
      <path d="M8 118 H150 C176 118 186 104 178 92" fill="none" stroke="#FBBF24" strokeWidth="7" strokeLinecap="round" />
      <path d="M40 116 V96 M120 116 V96" stroke="#FBBF24" strokeWidth="6" strokeLinecap="round" />
      <rect x="44" y="22" width="40" height="42" rx="5" fill="#34D399" /><path d="M64 22 V64 M44 40 H84" stroke="#fff" strokeWidth="6" />
      <rect x="82" y="34" width="34" height="32" rx="5" fill="#60A5FA" /><path d="M99 34 V66 M82 48 H116" stroke="#FDE68A" strokeWidth="5" />
      <path d="M10 34 C6 70 18 98 46 98 H124 C150 98 160 80 158 62 C140 66 128 58 112 58 H40 C28 58 24 46 22 32 C20 26 11 26 10 34 Z" fill="#DC2626" />
      <path d="M14 36 C12 66 24 90 48 90" fill="none" stroke="#fff" strokeWidth="3" opacity=".3" />
    </svg>
  );
}

function Scene({ d, mood }: { d: Delight; mood: string }) {
  switch (d.trick) {
    case 'peek': return <div className="dl-peek"><PennyWhale mood={`${mood} is-happy`} /></div>;
    case 'swim': return <div className="dl-swim"><div className="dl-wave"><PennyWhale mood={mood} />{[0, 1, 2, 3].map((i) => <b key={i} className="dl-trail" style={{ animationDelay: `${i * 0.45}s` }} />)}</div></div>;
    case 'leap': return <div className="dl-leap"><div className="dl-arc"><PennyWhale mood={`${mood} is-happy`} /></div><div className="dl-splash">{Array.from({ length: 9 }, (_, i) => <b key={i} style={{ ['--a' as string]: `${(i - 4) * 17}deg` }} />)}</div></div>;
    case 'roll': return <div className="dl-roll"><PennyWhale mood={`${mood} is-happy`} /></div>;
    case 'dance': return <><div className="dl-dance"><PennyWhale mood={`${mood} is-happy`} /></div><Bits kind="note" n={14} text={NOTES} /></>;
    case 'bubbles': return <Bits kind="bubble" n={26} />;
    case 'snow': return <Bits kind="flake" n={44} text={FLAKES} />;
    case 'confetti': return <Bits kind="confetti" n={60} />;
    case 'hearts': return <Bits kind="note heart" n={18} text={HEARTS} />;
    case 'rain': return <Bits kind="emoji" n={26} text={[d.emoji || '🐳']} />;
    case 'paws': return <div className="dl-paws">{Array.from({ length: 12 }, (_, i) => <b key={i} style={{ left: `${4 + i * 8}%`, top: `${i % 2 ? 26 : 0}px`, animationDelay: `${i * 0.24}s` }}><svg viewBox="0 0 40 40"><g fill="#fdba74"><ellipse cx="20" cy="27" rx="10" ry="8.5" /><ellipse cx="7" cy="17" rx="4" ry="5.5" /><ellipse cx="15" cy="9" rx="4" ry="6" /><ellipse cx="25" cy="9" rx="4" ry="6" /><ellipse cx="33" cy="17" rx="4" ry="5.5" /></g></svg></b>)}</div>;
    case 'wish': return <><div className="dl-wish"><span>11:11</span>Make a wish</div><Bits kind="star" n={20} text={['✦', '✧']} /></>;
    case 'sleigh': return <><div className="dl-sleigh"><div className="dl-wave"><Sleigh /><u /><PennyWhale mood="has-santa" /></div></div><Bits kind="flake" n={26} text={FLAKES} /></>;
    default: return null;
  }
}

export function DelightLayer({ mood = '', quiet = false }: { mood?: string; quiet?: boolean }) {
  const [now, setNow] = useState<(Delight & { n: number }) | null>(null);
  const busy = useRef(false);
  const hush = useRef(quiet);
  hush.current = quiet;
  useEffect(() => {
    let timer = 0;
    let n = 0;
    const off = onDelight((d) => {
      // One at a time; never over an intercom call or while Penny is talking.
      if (busy.current || hush.current) return;
      busy.current = true;
      setNow({ ...d, n: ++n });
      timer = window.setTimeout(() => { busy.current = false; setNow(null); }, TRICK_MS[d.trick]);
    });
    return () => { off(); window.clearTimeout(timer); busy.current = false; };
  }, []);
  if (!now) return null;
  const hat = HOLIDAY.includes(now.trick) ? mood.split(' ').filter((c) => c.startsWith('has-') || c === 'is-chilly').join(' ') : '';
  return <div className="dl-layer" key={now.n} aria-hidden="true"><Scene d={now} mood={hat} /></div>;
}
