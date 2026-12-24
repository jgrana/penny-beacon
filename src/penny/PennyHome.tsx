/**
 * Penny home: the Grana family's wall dashboard, as Beacon's Dashboard screen.
 *
 * Ported from the /penny Home Assistant panel (penny-view-assist
 * js_modules/penny_wall.js). Family members and calendar events come from
 * Beacon; live device state comes from the Home Assistant frontend's own
 * `hass` (see useParentHass). Taps open Beacon's own screens where Beacon has
 * one (weather, calendar, grocery) and Penny's Browser Mod popups otherwise.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AudioWaveform, BellRing, Blinds, CalendarDays, Cctv, ChevronLeft, ChevronRight, CircleAlert, Clock, Cloud, CloudDrizzle, CloudFog,
  CloudHail, CloudLightning, CloudMoon, CloudRain, CloudRainWind, CloudSnow, CloudSun, DoorOpen, Fan, GitPullRequest, LoaderCircle, Lightbulb,
  LightbulbOff, Lock, Moon, Music, Pause, Play, Power, SkipBack, SkipForward, Speaker, Sun, TextSearch, Thermometer, Timer, Tv,
  Video, WifiOff, Wind, type LucideIcon,
} from 'lucide-react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { PENNY_DEFAULTS, type PennyConfig, type PennyRoom, playsWhiteNoise } from './config';
import { DinnerStrip } from './DinnerStrip';
import { Thermostat } from './Thermostat';
import { TimerSheet } from './TimerScreen';
import { countdown } from './screens';
import { BottomBoard } from './TodoPanel';
import { CHANGES_SENSOR, RESEARCH_SENSOR, stepText } from './useResearch';
import { playDelight, tapCounter } from './delight';
import { useSwipe } from './useSwipe';
import { useTapped } from './useTapped';
import { RoomSheet, roomEntities, roomExtras, type ExtraKind } from './RoomSheet';
import { browserModId, type Hass, type HassEntity } from './useParentHass';
import './penny-home.css';
import './notes.css';

interface Props {
  hass: Hass;
  members: FamilyMember[];
  events: CalendarEvent[];
  config?: Partial<PennyConfig>;
  /** Which days the calendar shows: 0 starts today, 1 the days after that (App loads their events). */
  calPage?: number;
  onCalPage?: (page: number) => void;
  onOpenWeather: () => void;
  onOpenTimer?: () => void;
  onOpenCalendar: () => void;
  onOpenGrocery: () => void;
  onOpenMeals?: () => void;
  onOpenNotes?: () => void;
  onOpenResearch?: (id?: string) => void;
  onOpenWhatsNew?: () => void;
  onEventClick?: (event: CalendarEvent) => void;
}

/* ------------------------------------------------------------------ helpers */
const fmtTime = (d: Date, withMin = true) =>
  d.toLocaleTimeString('en-US', withMin ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' });
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const hexA = (hex: string | undefined, a: number) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(96,165,250,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'Just now' : m === 1 ? '1 min ago' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export const WX_TEXT: Record<string, string> = {
  'clear-night': 'Clear', cloudy: 'Cloudy', fog: 'Fog', hail: 'Hail', lightning: 'Storms', 'lightning-rainy': 'Storms',
  partlycloudy: 'Partly cloudy', pouring: 'Heavy rain', rainy: 'Rain', snowy: 'Snow', 'snowy-rainy': 'Sleet',
  sunny: 'Sunny', windy: 'Windy', 'windy-variant': 'Windy', exceptional: 'Alert',
};

export function WxIcon({ cond, at, size }: { cond: string; at?: Date; size: number }) {
  const night = at ? at.getHours() < 6 || at.getHours() >= 18 : false;
  // Whatever color the cloud has, what falls from it is blue (penny-home.css).
  const p = { size, strokeWidth: 1.8, className: /rain|pouring|snow|hail/.test(cond) && !/lightning/.test(cond) ? 'wx-wet' : undefined };
  switch (cond) {
    case 'clear-night': return <Moon {...p} />;
    case 'sunny': return night ? <Moon {...p} /> : <Sun {...p} />;
    case 'partlycloudy': return night ? <CloudMoon {...p} /> : <CloudSun {...p} />;
    case 'fog': return <CloudFog {...p} />;
    case 'hail': return <CloudHail {...p} />;
    case 'lightning': case 'lightning-rainy': return <CloudLightning {...p} />;
    case 'pouring': return <CloudRainWind {...p} />;
    case 'rainy': return <CloudRain {...p} />;
    case 'snowy': return <CloudSnow {...p} />;
    case 'snowy-rainy': return <CloudDrizzle {...p} />;
    case 'windy': case 'windy-variant': return <Wind {...p} />;
    case 'exceptional': return <CircleAlert {...p} />;
    default: return <Cloud {...p} />;
  }
}

/** Easter egg: three quick taps on the clock and Penny swims by. */
const clockTaps = tapCounter(3);

/* -------------------------------------------------------------------- hooks */
function useNow(ms: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

interface Forecast { datetime: string; condition: string; temperature: number; templow?: number; precipitation_probability?: number }

export function useForecasts(hass: Hass, entity: string) {
  const [hourly, setHourly] = useState<Forecast[]>([]);
  const [daily, setDaily] = useState<Forecast[]>([]);
  const conn = hass.connection;
  useEffect(() => {
    const unsubs: Array<() => void> = [];
    let gone = false;
    for (const type of ['hourly', 'daily'] as const) {
      conn.subscribeMessage((msg) => {
        if (type === 'hourly') setHourly(msg.forecast || []);
        else setDaily(msg.forecast || []);
      }, { type: 'weather/subscribe_forecast', forecast_type: type, entity_id: entity })
        .then((u) => (gone ? u() : unsubs.push(u)))
        .catch((e) => console.warn('Penny: forecast', type, e));
    }
    return () => { gone = true; unsubs.forEach((u) => { try { u(); } catch { /* closed */ } }); };
  }, [conn, entity]);
  return { hourly, daily };
}

/* ----------------------------------------------------------------- component */
export function PennyHome({
  hass: liveHass, members, events, config, calPage = 0, onCalPage, onOpenWeather, onOpenTimer, onOpenCalendar, onOpenGrocery, onOpenMeals, onOpenNotes, onOpenResearch, onOpenWhatsNew, onEventClick,
}: Props) {
  const hass = useTapped(liveHass);
  const cfg = useMemo(() => ({ ...PENNY_DEFAULTS, ...(config || {}) }), [config]);
  const st = useCallback((id?: string): HassEntity | undefined => (id ? hass.states[id] : undefined), [hass]);
  const member = useCallback((name?: string) => members.find((m) => m.name === name), [members]);

  const popup = useCallback((content: Record<string, unknown>) => {
    const id = browserModId();
    if (!id) return;
    hass.callService('browser_mod', 'popup', {
      browser_id: [id], size: 'wide', timeout: 120000, dismissable: true, content,
    }).catch((e) => console.warn('Penny: popup', e));
  }, [hass]);

  const toggle = useCallback((entityId: string, service = 'toggle') => {
    const domain = entityId.split('.')[0];
    hass.callService(domain, service, {}, { entity_id: entityId }).catch((e) => console.warn('Penny: toggle', e));
  }, [hass]);

  const [timersOpen, setTimersOpen] = useState(false);
  const [openRoom, setOpenRoom] = useState<PennyRoom | null>(null);
  const climateRoom = cfg.rooms.find((r) => r.climate && hass.states[r.climate]);

  return (
    <div className="penny-home">
      <div className="ph-wall">
        <Header onTimer={() => setTimersOpen(true)} cfg={cfg} st={st} member={member} onDoor={() => popup({ type: 'custom:penny-door' })}
          onResearch={onOpenResearch} onWhatsNew={onOpenWhatsNew}
          onNoiseOff={() => {
            if (cfg.white_noise && hass.states[cfg.white_noise]?.state === 'on') toggle(cfg.white_noise, 'turn_off');
            else if (cfg.white_noise_player) toggle(cfg.white_noise_player, 'media_stop');
          }} />
        <Weather hass={hass} cfg={cfg} st={st} onOpen={onOpenWeather} />
        <Cameras hass={hass} cfg={cfg} st={st} onOpen={(c) => (c.door
          ? popup({ type: 'custom:penny-door', title: c.name })
          : popup({ type: 'custom:penny-camera', stream: c.stream, name: c.name }))} />
        <WeekCalendar cfg={cfg} st={st} members={members} events={events} page={calPage} onPage={onCalPage}
          onOpen={onOpenCalendar} onEventClick={onEventClick} />
        <DinnerStrip hass={hass} onOpenMeals={onOpenMeals} />
        <BottomBoard hass={hass} cfg={cfg} member={member} tint={hexA} onOpenGrocery={onOpenGrocery} onNotes={onOpenNotes}
          face={(t) => <Face photo={personPhoto(cfg, st, t.member)} fallback={member(t.member)?.avatar || t.title[0]} />} />
        <Rooms hass={hass} cfg={cfg} st={st} toggle={toggle} onOpen={setOpenRoom} />
        <div className="ph-foot">
          <NowPlaying hass={hass} cfg={cfg} />
          {climateRoom?.climate && <Thermostat hass={hass} entity={climateRoom.climate} onOpen={() => setOpenRoom(climateRoom)} />}
        </div>
      </div>
      {timersOpen && <TimerSheet hass={hass} onClose={() => setTimersOpen(false)} onMore={onOpenTimer} />}
      {openRoom && (
        <RoomSheet
          hass={hass}
          cfg={cfg}
          room={openRoom}
          onClose={() => setOpenRoom(null)}
          onDoor={() => popup({ type: 'custom:penny-door' })}
          onCamera={(stream, _entity, name) => (stream
            ? popup({ type: 'custom:penny-camera', stream, name })
            : popup({ type: 'custom:penny-door', title: name }))}
        />
      )}
    </div>
  );
}

type St = (id?: string) => HassEntity | undefined;
type Cfg = PennyConfig;


/** Photo of a family member from their Home Assistant person (cfg.people), if it has one. */
export function personPhoto(cfg: Cfg, st: St, name?: string): string | undefined {
  if (!name) return undefined;
  const p = cfg.people.find((x) => x.name.toLowerCase() === name.toLowerCase());
  const pic = p ? st(p.person)?.attributes.entity_picture : undefined;
  return typeof pic === 'string' && pic ? pic : undefined;
}

function Face({ photo, fallback }: { photo?: string; fallback: ReactNode }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken) return <img className="face" src={photo} alt="" onError={() => setBroken(true)} />;
  return <>{fallback}</>;
}

/* ------------------------------------------------------------------- header */
function Header({ cfg, st, member, onDoor, onNoiseOff, onTimer, onResearch, onWhatsNew }: {
  cfg: Cfg; st: St; member: (n?: string) => FamilyMember | undefined;
  onDoor: () => void; onNoiseOff: () => void; onTimer: () => void; onResearch?: (id?: string) => void; onWhatsNew?: () => void;
}) {
  const now = useNow(1000);
  const [t, ap] = fmtTime(now).split(' ');

  const alerts: { cls: string; icon: ReactNode; title: string; sub?: string; act?: () => void }[] = [];
  const call = st(cfg.intercom);
  if (call && /ring/i.test(call.state)) {
    alerts.push({ cls: 'red', icon: <BellRing size={26} />, title: 'Someone’s at the front door', sub: 'tap to see', act: onDoor });
  }
  const va = st(cfg.va);
  for (const tm of (va?.attributes.timers as any[]) || []) {
    const end = new Date(tm.expires || tm.expiry || tm.expires_at || 0).getTime();
    if (!end) continue;
    const left = Math.max(0, Math.round((end - now.getTime()) / 1000));
    const name = String(tm.name || '').trim();
    alerts.push({
      cls: 'amber', icon: <Timer size={26} />, title: name ? `${name[0].toUpperCase()}${name.slice(1)} timer` : 'Timer',
      sub: left ? `${countdown(left)} left` : 'done', act: onTimer,
    });
  }
  const noise = st(cfg.white_noise);
  if (noise?.state === 'on' || playsWhiteNoise(st(cfg.white_noise_player))) {
    alerts.push({ cls: 'indigo', icon: <AudioWaveform size={26} />, title: 'White noise', sub: 'on in the nursery', act: onNoiseOff });
  }
  // What Penny is working on, and what is waiting to be read.
  const rs = st(RESEARCH_SENSOR)?.attributes;
  for (const r of (rs?.unread as { id: string; title: string }[]) || []) {
    alerts.push({ cls: 'blue', icon: <TextSearch size={26} />, title: r.title, sub: 'ready to read', act: () => onResearch?.(r.id) });
  }
  const busy = (rs?.running as { id: string; title: string; step: string; pages: number }[]) || [];
  if (busy.length === 1) {
    alerts.push({ cls: 'blue', icon: <LoaderCircle className="ph-spin" size={26} />, title: busy[0].title, sub: stepText(busy[0].step), act: () => onResearch?.() });
  } else if (busy.length) {
    alerts.push({ cls: 'blue', icon: <LoaderCircle className="ph-spin" size={26} />, title: `${busy.length} research questions`, sub: 'working on it', act: () => onResearch?.() });
  }
  for (const c of (st(CHANGES_SENSOR)?.attributes.open as { request: string; status: string }[]) || []) {
    alerts.push({
      cls: '', icon: c.status === 'ready' ? <GitPullRequest size={26} /> : <LoaderCircle className="ph-spin" size={26} />,
      title: c.request, sub: c.status === 'ready' ? 'to approve' : 'in progress', act: onWhatsNew,
    });
  }
  const offline = cfg.rooms.flatMap((r) => [r.light, r.cover, r.fan].filter(Boolean) as string[])
    .map((id) => st(id)).filter((s): s is HassEntity => s?.state === 'unavailable')
    .map((s) => s.attributes.friendly_name || s.entity_id);
  if (offline.length) {
    alerts.push({ cls: '', icon: <WifiOff size={26} />, title: offline.length === 1 ? `${offline[0]} is offline` : `${offline.length} devices offline` });
  }

  return (
    <div className="ph-head">
      <div className="ph-clock" onClick={() => { if (clockTaps()) playDelight('swim'); }}>
        <div className="t">{t}<small>{ap}</small></div>
        <div className="d">{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      </div>
      <div className="ph-alerts">
        {alerts.slice(0, 3).map((a, i) => (
          <button key={i} type="button" className={`ph-alert ${a.cls}`} onClick={a.act} disabled={!a.act}>
            {a.icon}<b>{a.title}</b>{a.sub && <span>&nbsp;· {a.sub}</span>}
          </button>
        ))}
      </div>
      <div className="ph-people">
        {cfg.people.map((p) => {
          const s = st(p.person);
          const m = member(p.name);
          const state = s ? s.state : 'unknown';
          const cls = state === 'home' ? 'home' : state === 'unknown' ? 'unknown' : 'away';
          const label = state === 'home' ? 'Home' : state === 'not_home' ? 'Away' : state === 'unknown' ? 'No phone' : state;
          const color = m?.color || '#64748b';
          return (
            <div key={p.person} className={`ph-card ph-person ${cls}`}>
              <div className="av" style={{ background: hexA(color, 0.22), borderColor: color }}>
                <Face photo={personPhoto(cfg, st, p.name)} fallback={m?.avatar || p.name[0]} />
              </div>
              <div className="n">{p.name}</div>
              <div className="s">{label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ weather */
function Weather({ hass, cfg, st, onOpen }: { hass: Hass; cfg: Cfg; st: St; onOpen: () => void }) {
  const { hourly, daily } = useForecasts(hass, cfg.weather);
  const w = st(cfg.weather);
  if (!w) return <div className="ph-card ph-wx" />;
  const a = w.attributes;
  const today = daily[0] || ({} as Forecast);
  const now = Date.now();
  const hours = hourly.filter((f) => new Date(f.datetime).getTime() > now).filter((_, i) => i % 3 === 0).slice(0, 5);
  const days = daily.slice(1, 6);
  const slot = (key: string, label: string, icon: ReactNode, v: number, extra?: string | null) => (
    <div className="slot" key={key}>
      <div className="h">{label}</div>{icon}<div className="v">{Math.round(v)}°</div>
      {extra != null && <div className="lo">{extra}</div>}
    </div>
  );
  return (
    <button type="button" className="ph-card ph-wx" onClick={onOpen}>
      <div className="now">
        <span className={`big ${/rain|pouring|snow/.test(w.state) ? 'wet' : ''}`}><WxIcon cond={w.state} at={new Date()} size={76} /></span>
        <div className="tmp">{Math.round(a.temperature)}°</div>
        <div className="cond">{WX_TEXT[w.state] || w.state}</div>
        <div className="hl">
          {today.temperature != null && `High ${Math.round(today.temperature)}°`}
          {today.templow != null && ` · Low ${Math.round(today.templow)}°`}
        </div>
      </div>
      <div className="row">
        {hours.map((f) => {
          const d = new Date(f.datetime);
          return slot(f.datetime, fmtTime(d, false), <WxIcon cond={f.condition} at={d} size={38} />, f.temperature,
            f.precipitation_probability != null ? `${f.precipitation_probability}%` : null);
        })}
      </div>
      <div className="sep" />
      <div className="row">
        {days.map((f) => slot(f.datetime, new Date(f.datetime).toLocaleDateString('en-US', { weekday: 'short' }),
          <WxIcon cond={f.condition} size={38} />, f.temperature, f.templow != null ? `${Math.round(f.templow)}°` : null))}
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ cameras */
function onWallScreen() {
  // Nest snapshots come from go2rtc's API, which only listens on the Pi itself.
  try {
    return /^(localhost|127\.0\.0\.1)$/.test(window.parent.location.hostname);
  } catch {
    return /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  }
}

function Cameras({ cfg, st, onOpen }: { hass: Hass; cfg: Cfg; st: St; onOpen: (c: Cfg['cameras'][number]) => void }) {
  const [shots, setShots] = useState<Record<number, { src: string; at: number }>>({});
  const loading = useRef<Record<number, boolean>>({});
  const last = useRef<Record<number, number>>({});
  const stRef = useRef(st);
  stRef.current = st;
  const tick = useNow(60000);

  useEffect(() => {
    const local = onWallScreen();
    const timers: number[] = [];
    cfg.cameras.forEach((c, i) => {
      const every = (c.door ? cfg.door_refresh_min : cfg.nest_refresh_min) * 60000;
      if (Date.now() - (last.current[i] || 0) < every || loading.current[i]) return;
      let url: string | null = null;
      const now = Date.now();
      if (c.door) {
        const s = stRef.current(c.entity);
        if (s?.attributes.access_token) url = `/api/camera_proxy/${c.entity}?token=${s.attributes.access_token}&t=${now}`;
      } else if (local && c.stream) {
        url = `http://localhost:${cfg.go2rtc_port}/api/frame.jpeg?src=${encodeURIComponent(c.stream)}&t=${now}`;
      }
      if (!url) return;
      loading.current[i] = true;
      // Stagger Nest cameras so only one stream starts at a time.
      timers.push(window.setTimeout(() => {
        const img = new Image();
        img.onload = () => {
          loading.current[i] = false;
          last.current[i] = Date.now();
          setShots((p) => ({ ...p, [i]: { src: url as string, at: Date.now() } }));
        };
        img.onerror = () => { loading.current[i] = false; last.current[i] = Date.now() - every + 60000; };
        img.src = url as string;
      }, c.door ? 0 : i * 4000));
    });
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [tick, cfg]);

  return (
    <div className="ph-cams">
      {cfg.cameras.map((c, i) => {
        const shot = shots[i];
        return (
          <button key={c.name} type="button" className="ph-cam" onClick={() => onOpen(c)}>
            <div className="ph">{c.door ? <BellRing size={52} /> : <Cctv size={52} />}</div>
            {shot && <img alt="" src={shot.src} />}
            <div className="tag">{c.name}</div>
            <div className="age">{shot ? ago(shot.at) : (!c.door && !onWallScreen() ? 'Live view on the wall' : '')}</div>
            <div className="live"><i />Live</div>
          </button>
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------------- calendar */
interface Ev { src: CalendarEvent; title: string; s: Date; e: Date; allDay: boolean; color: string; busy: boolean }

/** How far the calendar swipes: about two months back, a year ahead. */
const PAGE_MIN = -12;
const PAGE_MAX = 73;
/** Back to today when nobody has touched the calendar for this long. */
const PAGE_RESET_MS = 2 * 60 * 1000;

function WeekCalendar({ cfg, st, members, events, page, onPage, onOpen, onEventClick }: {
  cfg: Cfg; st: St; members: FamilyMember[]; events: CalendarEvent[]; page: number; onPage?: (page: number) => void; onOpen: () => void; onEventClick?: (e: CalendarEvent) => void;
}) {
  const now = useNow(60000);
  const calColor = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      for (const id of [m.calendar_entity, ...(m.additional_calendar_entities || [])]) {
        if (id && !map.has(id)) map.set(id, m.color);
      }
    }
    return map;
  }, [members]);

  const evs: Ev[] = useMemo(() => {
    const busy = new Set(cfg.busy_calendars);
    const linked = calColor.size > 0;
    return events
      .filter((e) => !linked || calColor.has(e.calendarId))
      .map((e) => {
        const allDay = e.allDay;
        const s = allDay ? new Date(`${e.start.slice(0, 10)}T00:00:00`) : new Date(e.start);
        const en = allDay ? new Date(`${e.end.slice(0, 10)}T00:00:00`) : new Date(e.end);
        return { src: e, title: e.title || 'Busy', s, e: en, allDay, color: calColor.get(e.calendarId) || e.color, busy: busy.has(e.calendarId) };
      });
  }, [events, calColor, cfg.busy_calendars]);

  const go = (p: number) => onPage?.(Math.max(PAGE_MIN, Math.min(PAGE_MAX, p)));
  const swipe = useSwipe((dir) => go(page + dir));
  const [prevPage, setPrevPage] = useState(page);
  const [slide, setSlide] = useState('');
  if (page !== prevPage) { setPrevPage(page); setSlide(page > prevPage ? 'slide-fwd' : 'slide-back'); }
  useEffect(() => {
    if (!page || !onPage) return undefined;
    const id = window.setTimeout(() => onPage(0), PAGE_RESET_MS);
    return () => window.clearTimeout(id);
  }, [page, onPage]);

  const cal = cfg.calendar;
  const today = startOfDay(now);
  const day0 = addDays(today, page * cal.days);
  const days = Array.from({ length: cal.days }, (_, i) => addDays(day0, i));
  const rangeEnd = addDays(day0, cal.days);
  const timed = evs.filter((e) => !e.allDay && e.s < rangeEnd && e.e > day0);
  let h0 = cal.start;
  let h1 = cal.end;
  for (const e of timed) {
    h0 = Math.min(h0, Math.max(6, e.s.getHours()));
    h1 = Math.max(h1, Math.min(23, e.e.getHours() + (e.e.getMinutes() ? 1 : 0)));
  }
  const span = h1 - h0;
  const pct = (d: Date) => ((d.getHours() + d.getMinutes() / 60 - h0) / span) * 100;
  const next = evs.filter((e) => !e.allDay && !e.busy && e.s > now && e.s < addDays(today, cal.days)).sort((a, b) => +a.s - +b.s)[0];
  const whenLabel = (d: Date) => {
    const dd = Math.round((+startOfDay(d) - +today) / 86400000);
    return `${dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' })} ${fmtTime(d, d.getMinutes() !== 0)}`;
  };
  const last = days[days.length - 1];
  const rng = `${day0.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${last.toLocaleDateString('en-US',
    day0.getMonth() === last.getMonth() ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;

  const block = (e: Ev, style: React.CSSProperties, short = false, key?: string) => (
    <button
      key={key}
      type="button"
      className={`ph-ev ${e.busy ? 'busy' : ''} ${short ? 'short' : ''}`}
      style={{ ...style, backgroundColor: hexA(e.color, e.busy ? 0.14 : 0.26), borderColor: e.color }}
      onClick={(ev) => { ev.stopPropagation(); if (!e.busy && onEventClick) onEventClick(e.src); }}
    >
      <b>{e.title}</b>{!e.allDay && <small>{fmtTime(e.s)}–{fmtTime(e.e)}</small>}
    </button>
  );

  return (
    <div className="ph-card ph-cal" style={{ ['--days' as any]: cal.days }} {...(onPage ? swipe : {})}>
      <div className="top">
        <button type="button" className="rng" onClick={onOpen}><CalendarDays size={30} />{rng}</button>
        {onPage && (
          <div className="pg">
            <button type="button" onClick={() => go(page - 1)} disabled={page <= PAGE_MIN} aria-label="Earlier days"><ChevronLeft size={28} /></button>
            <button type="button" onClick={() => go(page + 1)} disabled={page >= PAGE_MAX} aria-label="Later days"><ChevronRight size={28} /></button>
          </div>
        )}
        <div className="legend">
          {members.filter((m) => m.calendar_entity || (m.additional_calendar_entities || []).length).map((m) => (
            <span key={m.id || m.name} className="lg" role="img" aria-label={m.name}
              onClick={/🐶|🐕|🐩/u.test(m.avatar || '') ? () => playDelight('paws') : undefined}>
              <i style={{ background: hexA(m.color, 0.35), borderColor: m.color }}>
                <Face photo={personPhoto(cfg, st, m.name)} fallback={m.avatar || m.name[0]} />
              </i>
            </span>
          ))}
          {cfg.busy_calendars.length > 0 && (
            <span className="lg busy"><i /> Busy</span>
          )}
        </div>
        {page !== 0 ? (
          <button type="button" className="back" onClick={() => go(0)}>Back to today</button>
        ) : next && (
          <div className="next"><Clock size={24} /><span><b>Next: {whenLabel(next.s)}</b> · {next.title}</span></div>
        )}
      </div>
      <div className={`pages ${slide}`} key={page}>
      <div className="days">
        <div />
        {days.map((d) => (
          <div key={dayKey(d)} className={dayKey(d) === dayKey(now) ? 'today' : ''}>
            <span>{d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}</span>
          </div>
        ))}
      </div>
      <div className="allday">
        <div />
        {days.map((d) => {
          const dEnd = addDays(d, 1);
          return (
            <div className="ad" key={dayKey(d)}>
              {evs.filter((e) => e.allDay && e.s < dEnd && e.e > d).slice(0, 2).map((e, i) => block(e, {}, false, `${i}`))}
            </div>
          );
        })}
      </div>
      <div className="grid">
        <div className="hrs">
          {Array.from({ length: span }, (_, i) => {
            const hh = h0 + i;
            // With a long day the rows get tight: every other hour, so the labels never touch.
            if (span > 9 && i % 2) return null;
            return <div key={hh} style={{ top: `${(i / span) * 100}%` }}>{hh % 12 || 12} {hh < 12 ? 'AM' : 'PM'}</div>;
          })}
        </div>
        {days.map((d) => {
          const dEnd = addDays(d, 1);
          const col = timed.filter((e) => e.s < dEnd && e.e > d).map((e) => ({
            ev: e,
            cs: e.s < d ? new Date(d.getTime() + h0 * 3600000) : e.s,
            ce: e.e > dEnd ? new Date(dEnd.getTime() - 60000) : e.e,
            lane: 0,
            lanes: 1,
          })).sort((a, b) => +a.cs - +b.cs || +b.ce - +a.ce);
          // Lay overlapping events side by side.
          const lanes: Date[] = [];
          for (const x of col) {
            let lane = lanes.findIndex((end) => end <= x.cs);
            if (lane < 0) { lane = lanes.length; lanes.push(x.ce); }
            lanes[lane] = x.ce;
            x.lane = lane;
          }
          for (const x of col) {
            x.lanes = col.filter((o) => o.cs < x.ce && o.ce > x.cs).reduce((m, o) => Math.max(m, o.lane + 1), 1);
          }
          const isToday = dayKey(d) === dayKey(now);
          return (
            <div key={dayKey(d)} className={`col ${isToday ? 'today' : ''}`}>
              {Array.from({ length: span + 1 }, (_, i) => <div key={i} className="line" style={{ top: `${(i / span) * 100}%` }} />)}
              {col.map((x, i) => {
                const top = Math.max(0, pct(x.cs));
                const bot = Math.min(100, pct(x.ce));
                if (bot <= 0 || top >= 100) return null;
                const w = 100 / x.lanes;
                const mins = (+x.ce - +x.cs) / 60000;
                return block(x.ev, {
                  position: 'absolute', top: `${top}%`, height: `max(calc(${bot - top}% - 3px), 30px)`,
                  left: `calc(${x.lane * w}% + 3px)`, width: `calc(${w}% - 6px)`,
                }, mins < 75, `${i}`);
              })}
              {isToday && now.getHours() >= h0 && now.getHours() < h1 && <div className="now" style={{ top: `${pct(now)}%` }} />}
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- rooms */
const EXTRA_ICON: Record<ExtraKind, LucideIcon> = {
  shades: Blinds, climate: Thermometer, fan: Fan, noise: AudioWaveform, tv: Tv, speaker: Speaker, camera: Cctv, switch: Power, lock: Lock,
};

/** Two buttons per room: the light (left, with the name), and one that says it opens the rest, with icons of what is in there. */
function Rooms({ hass, cfg, st, toggle, onOpen }: {
  hass: Hass; cfg: Cfg; st: St; toggle: (id: string, service?: string) => void; onOpen: (room: Cfg['rooms'][number]) => void;
}) {
  // Which devices are in which room only changes with Home Assistant's registries, not with every state.
  const count = Object.keys(hass.states).length;
  const inRoom = useMemo(() => cfg.rooms.map((r) => roomEntities(hass, cfg, r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cfg, hass.entities, hass.devices, count]);
  return (
    <div className="ph-rooms">
      {cfg.rooms.map((r, i) => {
        const light = st(r.light);
        const on = light?.state === 'on';
        const extras = roomExtras(hass, cfg, inRoom[i]);
        const open = () => onOpen(r);
        return (
          <div key={r.name} className={`ph-card ph-room ${on ? 'lit' : ''}`}>
            {light ? (
              <button type="button" className={`lt ${light.state === 'unavailable' ? 'off-line' : ''}`} aria-pressed={on}
                aria-label={`${r.name} light`} onClick={() => toggle(light.entity_id)}>
                {on ? <Lightbulb size={34} /> : <LightbulbOff size={34} />}
                <span className="nm">{r.name}</span>
              </button>
            ) : (
              <button type="button" className="lt plain" aria-label={`Open ${r.name}`} onClick={open}>
                {r.camera ? <Video size={34} /> : <DoorOpen size={34} />}
                <span className="nm">{r.name}</span>
              </button>
            )}
            <button type="button" className="more" onClick={open}
              aria-label={`${r.name} controls${extras.length ? `: ${extras.map((e) => e.label).join(', ')}` : ''}`}>
              <span className="ics">
                {extras.map((e) => {
                  const Icon = EXTRA_ICON[e.kind];
                  return <i key={e.kind} className={e.on ? `on ${e.kind}` : ''}><Icon size={26} /></i>;
                })}
              </span>
              <span className="go">{extras.length === 1 ? extras[0].label : 'Controls'}<ChevronRight size={20} /></span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------- now playing */
function NowPlaying({ hass, cfg }: { hass: Hass; cfg: Cfg }) {
  const hidden = new Set(cfg.hidden_players);
  const players = Object.values(hass.states).filter((s) => s.entity_id.startsWith('media_player.') && !hidden.has(s.entity_id));
  const p = players.find((s) => s.state === 'playing') || players.filter((s) => s.state === 'paused' && s.attributes.media_title)
    .sort((a, b) => +new Date(b.last_changed) - +new Date(a.last_changed))[0];
  const media = (service: string) => p && hass.callService('media_player', service, {}, { entity_id: p.entity_id })
    .catch((e) => console.warn('Penny: media', e));
  // Always there, so the room buttons above never move when music starts or stops.
  if (!p) {
    return (
      <div className="ph-card ph-np">
        <div className="art"><Music size={28} /></div>
        <div className="meta"><b className="muted">Nothing playing</b><span>Say “Hey Penny, play some music in the kitchen”</span></div>
      </div>
    );
  }
  const a = p.attributes;
  const artist = a.media_artist || a.media_album_name || a.app_name;
  return (
    <div className="ph-card ph-np">
      <div className="art" onClick={() => { if (p.state === 'playing') playDelight('dance'); }} style={a.entity_picture ? { backgroundImage: `url('${a.entity_picture}')` } : undefined}>
        {!a.entity_picture && <Music size={28} />}
        {p.state === 'playing' && <span className="eq" aria-hidden="true"><i /><i /><i /></span>}
      </div>
      <div className="meta"><b>{a.media_title || a.friendly_name}</b><span>{[artist, a.friendly_name].filter(Boolean).join(' · ')}</span></div>
      <div className="ctl">
        <button type="button" onClick={() => media('media_previous_track')} aria-label="Previous"><SkipBack size={26} /></button>
        <button type="button" className="pp" onClick={() => media('media_play_pause')} aria-label="Play or pause">
          {p.state === 'playing' ? <Pause size={26} /> : <Play size={26} />}
        </button>
        <button type="button" onClick={() => media('media_next_track')} aria-label="Next"><SkipForward size={26} /></button>
      </div>
    </div>
  );
}
