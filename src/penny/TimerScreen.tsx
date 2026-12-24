/**
 * Penny fork: the Timer screen. These are Penny's own timers (View Assist's), so one set here rings, stops and snoozes like one
 * set by voice, and voice timers show up here.
 */
import { useEffect, useRef, useState } from 'react';
import { AlarmClock, Baby, CakeSlice, CookingPot, Minus, Pause, Play, Plus, RotateCcw, Shirt, Timer as TimerIcon, Coffee, X } from 'lucide-react';
import { PENNY_DEFAULTS } from './config';
import { PennyWhale } from './DelightLayer';
import { countdown, spokenDuration, stepMinutes, timerViews, type VaTimer } from './screens';
import type { Hass } from './useParentHass';
import './room-sheet.css';
import './notes.css';
import './screens.css';

const NAMES = [['Pasta', CookingPot], ['Oven', CakeSlice], ['Laundry', Shirt], ['Nap', Baby], ['Tea', Coffee]] as const;
const QUICK = [1, 3, 5, 10, 15, 20, 30, 45, 60];
const COLORS = ['#fbbf24', '#60a5fa', '#34d399', '#c084fc'];
const R = 130;
const LEN = 2 * Math.PI * R;

/** Penny's running timers, and what can be done with them. */
export function useTimers(hass: Hass | null) {
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState('');
  const totals = useRef(new Map<string, number>()).current;
  const colors = useRef(new Map<string, string>()).current;
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(id); }, []);
  useEffect(() => { if (!note) return undefined; const id = window.setTimeout(() => setNote(''), 4500); return () => window.clearTimeout(id); }, [note]);

  const va = PENNY_DEFAULTS.va;
  const timers = timerViews(hass?.states[va]?.attributes.timers as VaTimer[] | undefined, now, totals);
  for (const t of timers) {
    if (!colors.has(t.id)) colors.set(t.id, COLORS.find((c) => !timers.some((x) => colors.get(x.id) === c)) || COLORS[colors.size % COLORS.length]);
  }

  const set = async (seconds: number, label: string) => {
    if (!hass) return;
    const r = await hass.callWS<{ response?: { timer_id?: string } }>({
      type: 'call_service', domain: 'view_assist', service: 'set_timer', return_response: true,
      service_data: { entity_id: va, type: 'Timer', time: spokenDuration(seconds), ...(label ? { name: label.toLowerCase() } : {}) },
    });
    if (!r?.response?.timer_id) throw new Error('not set');
  };
  const cancel = (id: string) => hass?.callWS({ type: 'call_service', domain: 'view_assist', service: 'cancel_timer', service_data: { timer_id: id }, return_response: true });
  // There is no "add time" for these timers: the new one is set first, so a hiccup never loses the old one.
  const add = async (id: string, minutes: number) => {
    const t = timers.find((x) => x.id === id);
    if (!t) return;
    try {
      await set(t.left + minutes * 60, t.name === 'Timer' ? '' : t.name);
      await cancel(id);
    } catch { setNote('The time couldn’t be added. The timer is still running.'); }
  };
  return { timers, colors, set, cancel, add, note, setNote };
}

type Timers = ReturnType<typeof useTimers>;

export function TimerRings({ timers, colors, add, cancel }: Pick<Timers, 'timers' | 'colors' | 'add' | 'cancel'>) {
  return (
    <>
      {timers.map((t) => (
        <div key={t.id} className={`sc-ring ${t.left <= 10 ? 'soon' : ''}`} style={{ color: colors.get(t.id) }}>
          <h2>{t.name}</h2>
          <div className="dial">
            <svg viewBox="0 0 300 300" aria-hidden="true">
              <circle cx="150" cy="150" r={R} className="track" />
              <circle cx="150" cy="150" r={R} className="prog" style={{ strokeDasharray: LEN, strokeDashoffset: LEN * (1 - t.frac) }} />
            </svg>
            <div className="in"><b className={t.text.length > 5 ? 'long' : ''}>{t.text}</b><small>ends {t.ends}</small></div>
          </div>
          <div className="acts">
            <button type="button" onClick={() => void add(t.id, 1)}>+1 min</button>
            <button type="button" onClick={() => void add(t.id, 5)}>+5 min</button>
            <button type="button" onClick={() => void cancel(t.id)} aria-label={`Cancel ${t.name}`}><X size={26} /></button>
          </div>
        </div>
      ))}
    </>
  );
}

export function TimerScreen({ hass }: { hass: Hass | null }) {
  const { timers, colors, set, cancel, add, note, setNote } = useTimers(hass);
  const [name, setName] = useState('');
  const [other, setOther] = useState(12);
  const start = (minutes: number) => {
    const label = name;
    setName('');
    set(minutes * 60, label).catch(() => setNote('That timer couldn’t be set. Is there already one just like it?'));
  };

  return (
    <div className="nt-view sc-view">
      <header className="nt-head">
        <div className="nt-title"><h1>Timer</h1><span>Say “Hey Penny, 10 minutes for the pasta”</span></div>
      </header>
      <div className="nt-scroll sc-timer">
        <section className={`sc-card sc-rings n${Math.min(timers.length, 4)}`}>
          {!timers.length && (
            <div className="sc-none"><PennyWhale mood="is-sleepy" className="awake" /><b>Nothing on the clock</b><span>Pick a time below and Penny wakes up.</span></div>
          )}
          <TimerRings timers={timers} colors={colors} add={add} cancel={cancel} />
        </section>

        <h3>What for? <em>optional</em></h3>
        <div className="sc-names">
          {NAMES.map(([n, Icon]) => (
            <button key={n} type="button" className={name === n ? 'on' : ''} aria-pressed={name === n} onClick={() => setName(name === n ? '' : n)}>
              <Icon size={28} />{n}
            </button>
          ))}
        </div>

        <h3>{name ? `Start the ${name.toLowerCase()} timer` : 'Start a timer'}</h3>
        <div className="sc-quick">
          {QUICK.map((m) => (
            <button key={m} type="button" onClick={() => start(m)} aria-label={m === 60 ? '1 hour' : `${m} minutes`}>
              <b>{m === 60 ? 1 : m}</b><span>{m === 60 ? 'hour' : 'min'}</span>
            </button>
          ))}
        </div>

        <div className="sc-two">
          <section className="sc-card sc-other">
            <h4><TimerIcon size={24} />Other time</h4>
            <div className="row">
              <button type="button" className="rd" onClick={() => setOther(stepMinutes(other, -1))} aria-label="Less"><Minus size={34} /></button>
              <div className="v"><b>{other >= 60 ? `${Math.floor(other / 60)}:${String(other % 60).padStart(2, '0')}` : other}</b><span>{other >= 60 ? 'hours' : 'min'}</span></div>
              <button type="button" className="rd" onClick={() => setOther(stepMinutes(other, 1))} aria-label="More"><Plus size={34} /></button>
            </div>
            <button type="button" className="go" onClick={() => start(other)}>Start</button>
          </section>
          <Stopwatch />
        </div>
      </div>
      {note && <div className="nt-toast" role="status">{note}</div>}
    </div>
  );
}

// Kept outside the component, so it goes on while somebody looks at another screen.
const watch = { from: 0, before: 0 };
function Stopwatch() {
  const [, tick] = useState(0);
  const running = watch.from > 0;
  useEffect(() => {
    if (!running) return undefined;
    const id = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [running]);
  const ms = watch.before + (running ? Date.now() - watch.from : 0);
  const act = (f: () => void) => () => { f(); tick((n) => n + 1); };
  return (
    <section className="sc-card sc-other">
      <h4><AlarmClock size={24} />Stopwatch</h4>
      <div className="row"><div className="v"><b>{countdown(Math.floor(ms / 1000))}</b></div></div>
      <div className="duo">
        <button type="button" className="go" onClick={act(() => { if (running) { watch.before = ms; watch.from = 0; } else watch.from = Date.now(); })}>
          {running ? <><Pause size={26} />Stop</> : <><Play size={26} />{ms ? 'Go on' : 'Start'}</>}
        </button>
        <button type="button" className="go plain" disabled={!ms} onClick={act(() => { watch.from = 0; watch.before = 0; })} aria-label="Reset"><RotateCcw size={26} /></button>
      </div>
    </section>
  );
}

/** Tapped on the dashboard: the running timers in a panel, with their buttons. Closes when the last one is gone. */
export function TimerSheet({ hass, onClose, onMore }: { hass: Hass; onClose: () => void; onMore?: () => void }) {
  const { timers, colors, add, cancel, note } = useTimers(hass);
  const none = timers.length === 0;
  const close = useRef(onClose);
  close.current = onClose;
  // A moment's patience: adding time swaps one timer for another.
  useEffect(() => {
    if (!none) return undefined;
    const id = window.setTimeout(() => close.current(), 1200);
    return () => window.clearTimeout(id);
  }, [none]);
  useEffect(() => {
    let id = 0;
    const poke = () => { window.clearTimeout(id); id = window.setTimeout(() => close.current(), 60000); };
    poke();
    window.addEventListener('pointerdown', poke, true);
    return () => { window.clearTimeout(id); window.removeEventListener('pointerdown', poke, true); };
  }, []);
  return (
    <div className="rs-backdrop" onClick={onClose}>
      <div className="rs-sheet sc-view sc-sheet" role="dialog" aria-label="Timers" onClick={(e) => e.stopPropagation()}>
        <header className="rs-head">
          <h2>{timers.length > 1 ? 'Timers' : 'Timer'}</h2>
          <div className="rs-head-btns">
            {onMore && <button type="button" className="rs-all" onClick={onMore}><Plus size={26} />New timer</button>}
            <button type="button" className="rs-close" onClick={onClose} aria-label="Close"><X size={30} /></button>
          </div>
        </header>
        <div className={`sc-rings n${Math.min(timers.length, 4)}`}>
          {none ? <div className="sc-none"><b>No timers running</b></div> : <TimerRings timers={timers} colors={colors} add={add} cancel={cancel} />}
        </div>
        {note && <div className="nt-toast" role="status">{note}</div>}
      </div>
    </div>
  );
}
