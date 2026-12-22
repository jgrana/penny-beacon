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
  AudioWaveform, BellRing, Blinds, CalendarDays, Cctv, CircleAlert, Clock, Cloud, CloudDrizzle, CloudFog,
  CloudHail, CloudLightning, CloudMoon, CloudRain, CloudRainWind, CloudSnow, CloudSun, Fan, Lightbulb,
  LightbulbOff, Lock, LockOpen, Moon, Music, Pause, Pin, Play, ShoppingCart, SkipBack, SkipForward, StickyNote, Sun, Timer,
  Video, WifiOff, Wind,
} from 'lucide-react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { PENNY_DEFAULTS, type PennyConfig, type PennyRoom, playsWhiteNoise } from './config';
import { DinnerStrip } from './DinnerStrip';
import { useNotes } from './useNotes';
import { RoomSheet } from './RoomSheet';
import { browserModId, type Hass, type HassEntity } from './useParentHass';
import './penny-home.css';
import './notes.css';

interface Props {
  hass: Hass;
  members: FamilyMember[];
  events: CalendarEvent[];
  config?: Partial<PennyConfig>;
  onOpenWeather: () => void;
  onOpenCalendar: () => void;
  onOpenGrocery: () => void;
  onOpenMeals?: () => void;
  onOpenNotes?: () => void;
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

const WX_TEXT: Record<string, string> = {
  'clear-night': 'Clear', cloudy: 'Cloudy', fog: 'Fog', hail: 'Hail', lightning: 'Storms', 'lightning-rainy': 'Storms',
  partlycloudy: 'Partly cloudy', pouring: 'Heavy rain', rainy: 'Rain', snowy: 'Snow', 'snowy-rainy': 'Sleet',
  sunny: 'Sunny', windy: 'Windy', 'windy-variant': 'Windy', exceptional: 'Alert',
};

function WxIcon({ cond, at, size }: { cond: string; at?: Date; size: number }) {
  const night = at ? at.getHours() < 6 || at.getHours() >= 18 : false;
  const p = { size, strokeWidth: 1.8 };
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

function useForecasts(hass: Hass, entity: string) {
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
  hass, members, events, config, onOpenWeather, onOpenCalendar, onOpenGrocery, onOpenMeals, onOpenNotes, onEventClick,
}: Props) {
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

  const [openRoom, setOpenRoom] = useState<PennyRoom | null>(null);

  return (
    <div className="penny-home">
      <div className="ph-wall">
        <Header hass={hass} cfg={cfg} st={st} member={member} onNotes={onOpenNotes} onDoor={() => popup({ type: 'custom:penny-door' })}
          onNoiseOff={() => {
            if (cfg.white_noise && hass.states[cfg.white_noise]?.state === 'on') toggle(cfg.white_noise, 'turn_off');
            else if (cfg.white_noise_player) toggle(cfg.white_noise_player, 'media_stop');
          }} />
        <Weather hass={hass} cfg={cfg} st={st} onOpen={onOpenWeather} />
        <Cameras hass={hass} cfg={cfg} st={st} onOpen={(c) => (c.door
          ? popup({ type: 'custom:penny-door', title: c.name })
          : popup({ type: 'custom:penny-camera', stream: c.stream, name: c.name }))} />
        <WeekCalendar cfg={cfg} st={st} members={members} events={events} onOpen={onOpenCalendar} onEventClick={onEventClick} />
        <DinnerStrip hass={hass} onOpenMeals={onOpenMeals} />
        <Rooms cfg={cfg} st={st} toggle={toggle} onOpen={setOpenRoom}
          onCamera={(stream, name) => popup({ type: 'custom:penny-camera', stream, name })}
          onDoor={() => popup({ type: 'custom:penny-door' })} />
        <Tasks hass={hass} cfg={cfg} st={st} member={member} onOpenGrocery={onOpenGrocery} />
        <NowPlaying hass={hass} cfg={cfg} />
      </div>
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
function personPhoto(cfg: Cfg, st: St, name?: string): string | undefined {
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
function Header({ hass, cfg, st, member, onDoor, onNoiseOff, onNotes }: {
  hass: Hass; cfg: Cfg; st: St; member: (n?: string) => FamilyMember | undefined;
  onDoor: () => void; onNoiseOff: () => void; onNotes?: () => void;
}) {
  const { pinned, ready: notesReady } = useNotes(hass);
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
      cls: 'amber', icon: <Timer size={26} />, title: name ? `${name} timer` : 'Timer',
      sub: left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : 'done',
    });
  }
  const noise = st(cfg.white_noise);
  if (noise?.state === 'on' || playsWhiteNoise(st(cfg.white_noise_player))) {
    alerts.push({ cls: 'indigo', icon: <AudioWaveform size={26} />, title: 'White noise', sub: 'on in the nursery', act: onNoiseOff });
  }
  const offline = cfg.rooms.flatMap((r) => [r.light, r.cover, r.fan].filter(Boolean) as string[])
    .map((id) => st(id)).filter((s): s is HassEntity => s?.state === 'unavailable')
    .map((s) => s.attributes.friendly_name || s.entity_id);
  if (offline.length) {
    alerts.push({ cls: '', icon: <WifiOff size={26} />, title: offline.length === 1 ? `${offline[0]} is offline` : `${offline.length} devices offline` });
  }

  return (
    <div className="ph-head">
      <div className="ph-clock">
        <div className="t">{t}<small>{ap}</small></div>
        <div className="d">{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      </div>
      <div className={`ph-alerts ${pinned && alerts.length > 1 ? 'tight' : ''}`}>
        {alerts.slice(0, pinned ? 2 : 3).map((a, i) => (
          <button key={i} type="button" className={`ph-alert ${a.cls}`} onClick={a.act} disabled={!a.act}>
            {a.icon}<b>{a.title}</b>{a.sub && <span>&nbsp;· {a.sub}</span>}
          </button>
        ))}
        {pinned && (
          <button type="button" className="ph-note" onClick={onNotes} aria-label={`Note: ${pinned.title}`}>
            <Pin size={20} /><b>{pinned.title}</b>
            {pinned.text && alerts.length < 2 && <p style={{ WebkitLineClamp: alerts.length ? 1 : 4 }}>{pinned.text}</p>}
          </button>
        )}
        {!pinned && notesReady && !alerts.length && onNotes && (
          <button type="button" className="ph-note-add" onClick={onNotes}><StickyNote size={22} />Stick a note here</button>
        )}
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
        <span className="big"><WxIcon cond={w.state} at={new Date()} size={76} /></span>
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

function WeekCalendar({ cfg, st, members, events, onOpen, onEventClick }: {
  cfg: Cfg; st: St; members: FamilyMember[]; events: CalendarEvent[]; onOpen: () => void; onEventClick?: (e: CalendarEvent) => void;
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

  const cal = cfg.calendar;
  const day0 = startOfDay(now);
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
  const next = timed.filter((e) => e.s > now && !e.busy).sort((a, b) => +a.s - +b.s)[0];
  const whenLabel = (d: Date) => {
    const dd = Math.round((+startOfDay(d) - +day0) / 86400000);
    return `${dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long' })} · ${fmtTime(d)}`;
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
    <div className="ph-card ph-cal" style={{ ['--days' as any]: cal.days }}>
      <div className="top">
        <button type="button" className="rng" onClick={onOpen}><CalendarDays size={30} />{rng}</button>
        <div className="legend">
          {members.filter((m) => m.calendar_entity || (m.additional_calendar_entities || []).length).map((m) => (
            <span key={m.id || m.name} className="lg">
              <i style={{ background: hexA(m.color, 0.35), borderColor: m.color }}>
                <Face photo={personPhoto(cfg, st, m.name)} fallback={m.avatar || m.name[0]} />
              </i>
              {m.name}
            </span>
          ))}
          {cfg.busy_calendars.length > 0 && (
            <span className="lg busy"><i /> Busy</span>
          )}
        </div>
        {next && (
          <div className="next"><Clock size={24} /><span><b>Next up:</b> {next.title} · {whenLabel(next.s)}</span></div>
        )}
      </div>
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
  );
}

/* -------------------------------------------------------------------- rooms */
function Rooms({ cfg, st, toggle, onOpen, onCamera, onDoor }: {
  cfg: Cfg; st: St; toggle: (id: string, service?: string) => void; onOpen: (room: Cfg['rooms'][number]) => void;
  onCamera: (stream: string, name: string) => void; onDoor: () => void;
}) {
  // Optimistic flips while Home Assistant catches up.
  const [pending, setPending] = useState<Record<string, number>>({});
  const flip = (id: string) => {
    setPending((p) => ({ ...p, [id]: Date.now() }));
    toggle(id);
    window.setTimeout(() => setPending((p) => { const n = { ...p }; delete n[id]; return n; }), 2500);
  };
  const isOn = (s: HassEntity | undefined, onTest: (s: HassEntity) => boolean) => {
    if (!s) return false;
    const on = onTest(s);
    return pending[s.entity_id] ? !on : on;
  };
  return (
    <div className="ph-rooms">
      {cfg.rooms.map((r) => {
        const light = st(r.light); const cover = st(r.cover); const fan = st(r.fan); const noise = st(r.noise);
        const lock = st(r.lock); const temp = st(r.temp); const hum = st(r.humidity);
        const lightOn = isOn(light, (s) => s.state === 'on');
        const coverOpen = isOn(cover, (s) => s.state !== 'closed' && s.state !== 'unavailable');
        const fanOn = isOn(fan, (s) => s.state === 'on');
        // White noise the speaker plays on its own ("Hey Google, play white noise") counts as on;
        // tapping then stops the speaker instead of starting Penny's track over it.
        const otherNoise = !!noise && noise.state !== 'on' && r.noise === cfg.white_noise && playsWhiteNoise(st(cfg.white_noise_player));
        const noiseOn = isOn(noise, (s) => s.state === 'on') || otherNoise;
        const bits: ReactNode[] = [];
        if (temp && !isNaN(+temp.state)) bits.push(<b key="t">{Math.round(+temp.state)}°</b>);
        if (hum && !isNaN(+hum.state)) bits.push(`${Math.round(+hum.state)}% humidity`);
        if (!temp) {
          if (light) {
            bits.push(lightOn
              ? (light.attributes.brightness ? `Lights ${Math.round(light.attributes.brightness / 2.55)}%` : 'Lights on')
              : light.state === 'unavailable' ? 'Light offline' : 'Lights off');
          }
          if (fanOn) bits.push('Fan on');
          if (noiseOn) bits.push('White noise');
          if (lock) bits.push(lock.state === 'locked' ? 'Locked' : lock.state === 'unlocked' ? 'Unlocked' : lock.state);
          if (!bits.length && r.camera) bits.push(`${1 + (r.more_cameras || []).length} camera${(r.more_cameras || []).length ? 's' : ''}`);
        }
        const btn = (kind: string, ent: HassEntity | undefined, icon: ReactNode, on: boolean) => ent && (
          <button key={kind} type="button" className={`rb ${kind} ${on ? 'on' : ''} ${ent.state === 'unavailable' ? 'off-line' : ''}`}
            onClick={(e) => { e.stopPropagation(); flip(ent.entity_id); }} aria-label={`${r.name} ${kind}`}>
            {icon}
          </button>
        );
        return (
          <div
            key={r.name}
            className={`ph-card ph-room ${lightOn ? 'lit' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={`${r.name} details`}
            onClick={() => onOpen(r)}
            onKeyDown={(e) => { if (e.key === 'Enter') onOpen(r); }}
          >
            <div>
              <div className="nm">{r.name}</div>
              <div className="st">{bits.map((b, i) => <span key={i}>{i > 0 && ' · '}{b}</span>)}</div>
            </div>
            <div className="btns">
              {btn('light', light, lightOn ? <Lightbulb size={28} /> : <LightbulbOff size={28} />, lightOn)}
              {btn('cover', cover, <Blinds size={28} />, coverOpen)}
              {btn('fan', fan, <Fan size={28} />, fanOn)}
              {otherNoise && cfg.white_noise_player
                ? (
                  <button key="noise" type="button" className="rb noise on"
                    onClick={(e) => { e.stopPropagation(); toggle(cfg.white_noise_player as string, 'media_stop'); }}
                    aria-label={`${r.name} white noise off`}>
                    <AudioWaveform size={28} />
                  </button>
                )
                : btn('noise', noise, <AudioWaveform size={28} />, noiseOn)}
              {r.camera && (
                <button type="button" className="rb cam" onClick={(e) => { e.stopPropagation(); onCamera(r.camera as string, r.camera_name || r.name); }} aria-label={`${r.camera_name || r.name} camera`}>
                  <Video size={28} />
                </button>
              )}
              {(r.more_cameras || []).map((c) => (
                <button key={c.stream} type="button" className="rb cam" onClick={(e) => { e.stopPropagation(); onCamera(c.stream, c.name); }} aria-label={`${c.name} camera`}>
                  <Video size={28} />
                </button>
              ))}
              {lock && (
                <button type="button" className={`rb lock ${lock.state}`} onClick={(e) => { e.stopPropagation(); onDoor(); }} aria-label="Front door">
                  {lock.state === 'unlocked' ? <LockOpen size={28} /> : <Lock size={28} />}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------- tasks */
interface TodoItem { uid: string; summary: string; status: string }

function Tasks({ hass, cfg, st, member, onOpenGrocery }: {
  hass: Hass; cfg: Cfg; st: St; member: (n?: string) => FamilyMember | undefined; onOpenGrocery: () => void;
}) {
  const [todos, setTodos] = useState<Record<string, TodoItem[] | null>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const sig = cfg.tasks.map((t) => { const s = st(t.entity); return s ? s.state + s.last_updated : '-'; }).join('|');

  const load = useCallback(async () => {
    const out: Record<string, TodoItem[] | null> = {};
    await Promise.all(cfg.tasks.map(async (t) => {
      if (!hass.states[t.entity]) { out[t.entity] = null; return; }
      try {
        const r = await hass.callWS<{ items: TodoItem[] }>({ type: 'todo/item/list', entity_id: t.entity });
        out[t.entity] = (r.items || []).filter((i) => i.status === 'needs_action');
      } catch { out[t.entity] = null; }
    }));
    setTodos(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.tasks, hass.callWS]);

  useEffect(() => { load(); }, [sig, load]);

  const complete = (entity: string, uid: string) => {
    if (done.has(uid)) return;
    setDone((d) => new Set(d).add(uid));
    hass.callService('todo', 'update_item', { item: uid, status: 'completed' }, { entity_id: entity })
      .catch((e) => console.warn('Penny: todo', e))
      .finally(() => window.setTimeout(() => {
        setDone((d) => { const n = new Set(d); n.delete(uid); return n; });
        load();
      }, 1200));
  };

  return (
    <div className="ph-tasks">
      {cfg.tasks.map((t) => {
        const m = t.member ? member(t.member) : undefined;
        const color = m?.color || '#64748b';
        const emoji = t.emoji || m?.avatar || t.title[0];
        const photo = t.emoji ? undefined : personPhoto(cfg, st, t.member);
        const items = todos[t.entity];
        const list = items || [];
        const shown = list.slice(0, 4);
        const grocery = t.entity === 'todo.shopping_list';
        return (
          <div key={t.entity} className="ph-card ph-list">
            <button type="button" className="hd" onClick={grocery ? onOpenGrocery : undefined} disabled={!grocery}>
              <div className="dot" style={{ background: hexA(color, 0.25) }}>{grocery && !t.emoji ? <ShoppingCart size={20} /> : <Face photo={photo} fallback={emoji} />}</div>
              <div className="t">{t.title}</div>
              <div className="c">{list.length || ''}</div>
            </button>
            {items === undefined ? null : items === null ? <div className="empty">List not found</div>
              : !list.length ? <div className="empty">All done ✨</div> : (
                <>
                  {shown.map((i) => (
                    <button key={i.uid} type="button" className={`item ${done.has(i.uid) ? 'done' : ''}`} onClick={() => complete(t.entity, i.uid)}>
                      <div className="bx" /><span>{i.summary}</span>
                    </button>
                  ))}
                  {list.length > shown.length && <div className="more">+{list.length - shown.length} more</div>}
                </>
              )}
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
      <div className="art" style={a.entity_picture ? { backgroundImage: `url('${a.entity_picture}')` } : undefined}>
        {!a.entity_picture && <Music size={28} />}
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
