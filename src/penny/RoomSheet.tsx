/**
 * Penny home: the full-screen sheet a room tile opens. It lists everything
 * Home Assistant has in that room's area (lights, shades, climate, fans,
 * switches, speakers and TVs, cameras, sensors) with controls sized for the
 * wall: per-light brightness and color, per-shade position, thermostat, fan speed and
 * volume. Entities named on the tile (from config.ts) are always included.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AudioWaveform, Blinds, ChevronDown, ChevronUp, Fan, Lightbulb, LightbulbOff, Lock, LockOpen, Minus, Music,
  Palette, Pause, Play, Plus, Power, Square, Thermometer, Tv, Video, Volume2, X,
} from 'lucide-react';
import { playsWhiteNoise, type PennyConfig, type PennyRoom } from './config';
import type { Hass, HassEntity } from './useParentHass';
import { LightColorPanel, colorKind, shownColor } from './LightColor';
import { moveTarget, targetOf, targetText } from './Thermostat';
import './room-sheet.css';

interface Props {
  hass: Hass;
  cfg: PennyConfig;
  room: PennyRoom;
  onClose: () => void;
  onCamera: (stream: string | undefined, entity: string, name: string) => void;
  onDoor: () => void;
}

const DOMAINS = ['light', 'cover', 'climate', 'fan', 'switch', 'input_boolean', 'media_player', 'camera', 'lock', 'sensor'];

/** Everything in the room: the area's entities plus the ones the tile names. */
export function roomEntities(hass: Hass, cfg: PennyConfig, room: PennyRoom): string[] {
  const hidden = new Set(cfg.sheet_hidden);
  const ids = new Set<string>();
  const areaOf = (eid: string) => {
    const e = hass.entities?.[eid];
    if (!e) return null;
    if (e.area_id) return e.area_id;
    const d = e.device_id ? hass.devices?.[e.device_id] : undefined;
    return d?.area_id ?? null;
  };
  if (room.area) {
    for (const eid of Object.keys(hass.states)) {
      const reg = hass.entities?.[eid];
      if (reg && (reg.hidden || reg.entity_category)) continue;
      if (areaOf(eid) !== room.area) continue;
      ids.add(eid);
    }
  }
  for (const eid of [room.light, room.cover, room.fan, room.noise, room.lock, room.temp, room.humidity, room.climate, ...(room.extra || [])]) {
    if (eid && hass.states[eid]) ids.add(eid);
  }
  return [...ids].filter((eid) => !hidden.has(eid) && DOMAINS.includes(eid.split('.')[0]));
}

export type ExtraKind = 'shades' | 'climate' | 'fan' | 'noise' | 'tv' | 'speaker' | 'camera' | 'switch' | 'lock';
export interface RoomExtra { kind: ExtraKind; label: string; on: boolean }

const isTv = (s: HassEntity) => s.entity_id.includes('_tv') || s.attributes.device_class === 'tv';

/** What a room has besides lights, for the button on its tile: one entry per kind, `on` when any of it is open, on or playing. */
export function roomExtras(hass: Hass, cfg: PennyConfig, ids: string[]): RoomExtra[] {
  const all = ids.map((id) => hass.states[id]).filter(Boolean);
  const of = (domain: string) => all.filter((s) => s.entity_id.startsWith(`${domain}.`));
  const out: RoomExtra[] = [];
  const add = (kind: ExtraKind, label: string, list: HassEntity[], on: (s: HassEntity) => boolean) => {
    if (list.length) out.push({ kind, label, on: list.some(on) });
  };
  const players = of('media_player');
  const cameras = of('camera');
  const switches = [...of('input_boolean'), ...of('switch')];
  const noise = switches.filter((s) => s.entity_id === cfg.white_noise);
  add('shades', 'Shades', of('cover'), (s) => ['open', 'opening', 'closing'].includes(s.state));
  const climate = of('climate');
  const now = climate[0]?.attributes.current_temperature;
  add('climate', now != null ? `${Math.round(now)}°` : 'Climate', climate, (s) => ['heating', 'cooling'].includes(s.attributes.hvac_action));
  add('fan', 'Fan', of('fan'), (s) => s.state === 'on');
  add('noise', 'Noise', noise, (s) => s.state === 'on' || playsWhiteNoise(cfg.white_noise_player ? hass.states[cfg.white_noise_player] : undefined));
  add('switch', 'Switches', switches.filter((s) => !noise.includes(s)), (s) => s.state === 'on');
  // A room with a TV shows one icon for TV and speakers, so the tile never needs more than three or four.
  // A Google display calls itself a TV, but to people it's the kitchen speaker.
  const realTv = (s: HassEntity) => isTv(s) && !s.entity_id.includes('_display');
  const hasTv = players.some(realTv);
  add(hasTv ? 'tv' : 'speaker', hasTv ? 'TV' : 'Speaker', players,
    (s) => s.state === 'playing' || (realTv(s) && !['off', 'standby', 'unavailable', 'unknown'].includes(s.state)));
  add('camera', 'Camera', cameras, () => false);
  add('lock', 'Lock', of('lock'), (s) => s.state === 'unlocked');
  return out;
}

const KIND: Record<string, string> = {
  light: 'Light', cover: 'Shade', fan: 'Fan', camera: 'Camera', media_player: 'Speaker', switch: 'Switch', input_boolean: 'Switch',
};

/** "Master Bedroom John's light" -> "John's light"; "Living Room 1" -> "Shade 1"; "Living Room" -> "Main lights". */
let SHEET_NAMES: Record<string, string> = {};
function shortName(s: HassEntity, room: PennyRoom, area?: string): string {
  if (SHEET_NAMES[s.entity_id]) return SHEET_NAMES[s.entity_id];
  const domain = s.entity_id.split('.')[0];
  const full = String(s.attributes.friendly_name || s.entity_id.split('.')[1].replace(/_/g, ' '));
  if ([room.name, area].filter(Boolean).some((x) => (x as string).toLowerCase() === full.toLowerCase())) {
    return domain === 'light' ? 'Main lights' : domain === 'cover' ? 'All shades' : full;
  }
  let n = full;
  for (const prefix of [area, room.name, 'Master Bedroom'].filter(Boolean) as string[]) {
    if (n.toLowerCase().startsWith(prefix.toLowerCase() + ' ') && n.length > prefix.length + 1) {
      n = n.slice(prefix.length + 1);
      break;
    }
  }
  if (/^\d+$/.test(n)) n = `${KIND[domain] || 'Device'} ${n}`;
  return n.charAt(0).toUpperCase() + n.slice(1);
}

const isGroup = (s: HassEntity) => Array.isArray(s.attributes.entity_id) && s.attributes.entity_id.length > 0;
const offline = (s: HassEntity) => s.state === 'unavailable' || s.state === 'unknown';

/** A slider that shows its value while dragging and calls Home Assistant once, on release. */
export function Slider({ value, min = 0, max = 100, step = 1, disabled, onCommit, label }: {
  value: number; min?: number; max?: number; step?: number; disabled?: boolean; onCommit: (v: number) => void; label: string;
}) {
  const [local, setLocal] = useState<number | null>(null);
  const shown = local ?? value;
  const pct = ((shown - min) / (max - min)) * 100;
  const commit = () => {
    if (local == null) return;
    onCommit(local);
    window.setTimeout(() => setLocal(null), 1500);
  };
  return (
    <input
      className="rs-slider"
      type="range"
      min={min}
      max={max}
      step={step}
      value={shown}
      disabled={disabled}
      aria-label={label}
      style={{ ['--pct' as any]: `${pct}%` }}
      onChange={(e) => setLocal(Number(e.target.value))}
      onPointerUp={commit}
      onTouchEnd={commit}
      onKeyUp={commit}
    />
  );
}

function wallScreen() {
  try {
    return /^(localhost|127\.0\.0\.1)$/.test(window.parent.location.hostname);
  } catch {
    return false;
  }
}

export function RoomSheet({ hass, cfg, room, onClose, onCamera, onDoor }: Props) {
  const [opened] = useState(() => Date.now());
  const [colorOf, setColorOf] = useState<string | null>(null);
  SHEET_NAMES = cfg.sheet_names;
  const areaName = room.area ? hass.areas?.[room.area]?.name : undefined;
  const ids = useMemo(() => roomEntities(hass, cfg, room), [hass, cfg, room]);
  const st = (id: string) => hass.states[id];
  const call = (domain: string, service: string, entity: string | string[], data: Record<string, unknown> = {}) =>
    hass.callService(domain, service, data, { entity_id: entity }).catch((e) => console.warn('Penny room:', e));

  // Close on Escape, and on its own after 3 minutes untouched.
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = window.setTimeout(onClose, 180000);
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(onClose, 180000); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', poke, true);
    window.addEventListener('keydown', key);
    return () => { window.clearTimeout(timer); window.removeEventListener('pointerdown', poke, true); window.removeEventListener('keydown', key); };
  }, [onClose]);

  const of = (domain: string) => ids.filter((id) => id.startsWith(`${domain}.`)).map(st).filter(Boolean)
    .sort((a, b) => Number(isGroup(b)) - Number(isGroup(a)) || shortName(a, room, areaName).localeCompare(shortName(b, room, areaName)));

  const lights = of('light');
  const lightGroup = lights.find(isGroup);
  const lightList = lights.filter((l) => !isGroup(l) || lights.length === 1);
  const covers = of('cover');
  const coverGroup = covers.find(isGroup);
  const coverList = covers.filter((c) => !isGroup(c) || covers.length === 1);
  const climates = of('climate');
  const fans = of('fan');
  const switches = [...of('input_boolean'), ...of('switch')];
  const cameras = of('camera');
  const locks = of('lock');
  const sensors = of('sensor').filter((s) => ['temperature', 'humidity'].includes(s.attributes.device_class) && !isNaN(+s.state));

  // One player per device: Music Assistant twins ("_music") and old "_2" copies collapse,
  // and whichever copy is playing wins.
  const players = useMemo(() => {
    const groups = new Map<string, HassEntity[]>();
    for (const p of of('media_player')) {
      const key = shortName(p, room, areaName).toLowerCase();
      groups.set(key, [...(groups.get(key) || []), p]);
    }
    return [...groups.values()].map((g) => g.find((p) => p.state === 'playing') || g.find((p) => p.state === 'paused')
      || g.find((p) => !/(_music|_\d)$/.test(p.entity_id)) || g[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, hass.states]);

  // Count real bulbs; a Hue room group can say "on" while every bulb in it is off or offline.
  const bulbs = lights.filter((l) => !isGroup(l));
  const anyLightOn = (bulbs.length ? bulbs : lights).some((l) => l.state === 'on');
  const bulbsOn = bulbs.filter((l) => l.state === 'on').length;
  const lightIds = (lightGroup ? [lightGroup] : lightList).map((l) => l.entity_id);

  const section = (title: string, icon: ReactNode, body: ReactNode, action?: ReactNode) => (
    <section className="rs-section">
      <div className="rs-section-hd">{icon}<h3>{title}</h3>{action}</div>
      {body}
    </section>
  );

  const paletteButton = (l: HassEntity, name: string, text?: string) => (
    <button type="button" className="rs-palette" aria-label={`${name} color`} aria-expanded={colorOf === l.entity_id}
      style={{ boxShadow: shownColor(l) && `inset 0 0 0 4px ${shownColor(l)}` }} onClick={() => setColorOf(colorOf === l.entity_id ? null : l.entity_id)}>
      <Palette size={text ? 22 : 28} />{text && <span>{text}</span>}
    </button>
  );
  const colorPanel = (l: HassEntity, name: string) => colorOf === l.entity_id && !offline(l) && (
    <LightColorPanel light={l} name={name} onPick={(data) => call('light', 'turn_on', l.entity_id, data)} />
  );
  // One color for the whole room, when its group can do that.
  const roomColor = lightGroup && lightList.length > 1 && colorKind(lightGroup) && !offline(lightGroup) ? lightGroup : undefined;

  const lightRow = (l: HassEntity) => {
    const on = l.state === 'on';
    const dimmable = (l.attributes.supported_color_modes || []).some((m: string) => m !== 'onoff');
    const pct = on ? Math.round(((l.attributes.brightness ?? 255) / 255) * 100) : 0;
    return (
      <Fragment key={l.entity_id}>
      <div className={`rs-row light ${on ? 'on' : ''} ${offline(l) ? 'offline' : ''}`}>
        <button type="button" className="rs-toggle" onClick={() => call('light', 'toggle', l.entity_id)} disabled={offline(l)}>
          {on ? <Lightbulb size={30} /> : <LightbulbOff size={30} />}
        </button>
        <div className="rs-main">
          <div className="rs-name">{shortName(l, room, areaName)}{isGroup(l) && <span className="rs-tag">All</span>}</div>
          <div className="rs-state">{offline(l) ? 'Offline' : on ? (dimmable ? `${pct}%` : 'On') : 'Off'}</div>
          {dimmable && !offline(l) && (
            <Slider label={`${shortName(l, room, areaName)} brightness`} value={pct} min={0} max={100}
              onCommit={(v) => (v === 0 ? call('light', 'turn_off', l.entity_id) : call('light', 'turn_on', l.entity_id, { brightness_pct: v }))} />
          )}
        </div>
        {colorKind(l) && !offline(l) && <div className="rs-btns">{paletteButton(l, shortName(l, room, areaName))}</div>}
      </div>
      {colorPanel(l, shortName(l, room, areaName))}
      </Fragment>
    );
  };

  const coverRow = (c: HassEntity) => {
    const pos = c.attributes.current_position;
    const label = offline(c) ? 'Offline' : pos != null ? (pos === 0 ? 'Closed' : pos === 100 ? 'Open' : `${pos}% open`) : c.state;
    return (
      <div key={c.entity_id} className={`rs-row cover ${c.state !== 'closed' && !offline(c) ? 'on' : ''} ${offline(c) ? 'offline' : ''}`}>
        <div className="rs-icon"><Blinds size={30} /></div>
        <div className="rs-main">
          <div className="rs-name">{shortName(c, room, areaName)}{isGroup(c) && <span className="rs-tag">All</span>}</div>
          <div className="rs-state">{label}</div>
          {pos != null && !offline(c) && (
            <Slider label={`${shortName(c, room, areaName)} position`} value={pos}
              onCommit={(v) => call('cover', 'set_cover_position', c.entity_id, { position: v })} />
          )}
        </div>
        <div className="rs-btns">
          <button type="button" onClick={() => call('cover', 'open_cover', c.entity_id)} disabled={offline(c)} aria-label="Open"><ChevronUp size={28} /></button>
          <button type="button" onClick={() => call('cover', 'stop_cover', c.entity_id)} disabled={offline(c)} aria-label="Stop"><Square size={20} /></button>
          <button type="button" onClick={() => call('cover', 'close_cover', c.entity_id)} disabled={offline(c)} aria-label="Close"><ChevronDown size={28} /></button>
        </div>
      </div>
    );
  };

  const climateCard = (c: HassEntity) => {
    const a = c.attributes;
    const unit = a.temperature_unit || '°';
    const target = targetOf(c);
    const eco = a.preset_mode === 'eco';
    const move = (by: number) => target && call('climate', 'set_temperature', c.entity_id,
      { ...moveTarget(target, by * (a.target_temp_step || 1), a.min_temp ?? 50, a.max_temp ?? 90) });
    const modes: string[] = a.hvac_modes || [];
    const MODE_NAME: Record<string, string> = { off: 'Off', heat: 'Heat', cool: 'Cool', heat_cool: 'Auto', auto: 'Auto', fan_only: 'Fan', dry: 'Dry' };
    return (
      <div key={c.entity_id} className="rs-climate">
        <div className="rs-climate-now">
          <span className="big">{a.current_temperature != null ? Math.round(a.current_temperature) : '–'}°</span>
          <span className="sub">Inside now{a.current_humidity != null ? ` · ${a.current_humidity}% humidity` : ''}{a.hvac_action ? ` · ${String(a.hvac_action).replace('_', ' ')}` : ''}</span>
        </div>
        {target && (
          <div className="rs-climate-set">
            <button type="button" aria-label="Lower" onClick={() => move(-1)}><Minus size={30} /></button>
            <div className="val"><span>{targetText(target)}</span><small>Set to{unit === '°C' ? ' °C' : ''}</small></div>
            <button type="button" aria-label="Raise" onClick={() => move(1)}><Plus size={30} /></button>
          </div>
        )}
        <div className="rs-chips">
          {modes.map((m) => (
            <button key={m} type="button" className={c.state === m ? 'active' : ''} onClick={() => call('climate', 'set_hvac_mode', c.entity_id, { hvac_mode: m })}>
              {MODE_NAME[m] || m}
            </button>
          ))}
          {(a.preset_modes || []).includes('eco') && (
            <button type="button" className={eco ? 'active' : ''} onClick={() => call('climate', 'set_preset_mode', c.entity_id, { preset_mode: eco ? 'none' : 'eco' })}>Eco</button>
          )}
        </div>
      </div>
    );
  };

  const fanRow = (f: HassEntity) => {
    const on = f.state === 'on';
    const pct = f.attributes.percentage ?? (on ? 100 : 0);
    const speeds = (f.attributes.supported_features ?? 0) & 1;
    return (
      <div key={f.entity_id} className={`rs-row fan ${on ? 'on' : ''} ${offline(f) ? 'offline' : ''}`}>
        <button type="button" className="rs-toggle" onClick={() => call('fan', 'toggle', f.entity_id)} disabled={offline(f)}><Fan size={30} /></button>
        <div className="rs-main">
          <div className="rs-name">{shortName(f, room, areaName)}</div>
          <div className="rs-state">{offline(f) ? 'Offline' : on ? (speeds ? `Speed ${Math.round(pct)}%` : 'On') : 'Off'}</div>
          {speeds && !offline(f) ? (
            <Slider label={`${shortName(f, room, areaName)} speed`} value={on ? pct : 0} step={f.attributes.percentage_step || 1}
              onCommit={(v) => (v === 0 ? call('fan', 'turn_off', f.entity_id) : call('fan', 'set_percentage', f.entity_id, { percentage: v }))} />
          ) : null}
        </div>
      </div>
    );
  };

  const switchRow = (s: HassEntity) => {
    const on = s.state === 'on';
    const noise = s.entity_id === cfg.white_noise;
    return (
      <button key={s.entity_id} type="button" className={`rs-row rs-switch noise ${on ? 'on' : ''} ${offline(s) ? 'offline' : ''}`}
        onClick={() => call(s.entity_id.split('.')[0], 'toggle', s.entity_id)} disabled={offline(s)}>
        <div className="rs-icon">{noise ? <AudioWaveform size={30} /> : <Power size={28} />}</div>
        <div className="rs-main">
          <div className="rs-name">{shortName(s, room, areaName)}</div>
          <div className="rs-state">{offline(s) ? 'Offline' : on ? 'On' : 'Off'}</div>
        </div>
        <div className={`rs-pill ${on ? 'on' : ''}`}><i /></div>
      </button>
    );
  };

  const playerRow = (p: HassEntity) => {
    const a = p.attributes;
    const tv = isTv(p);
    const playing = p.state === 'playing';
    const title = a.media_title ? [a.media_title, a.media_artist].filter(Boolean).join(' · ') : (p.state === 'off' ? 'Off' : p.state === 'idle' ? 'Idle' : offline(p) ? 'Offline' : p.state.charAt(0).toUpperCase() + p.state.slice(1));
    const vol = a.volume_level != null ? Math.round(a.volume_level * 100) : null;
    return (
      <div key={p.entity_id} className={`rs-row media ${playing ? 'on' : ''} ${offline(p) ? 'offline' : ''}`}>
        <div className="rs-art" style={a.entity_picture ? { backgroundImage: `url('${a.entity_picture}')` } : undefined}>
          {!a.entity_picture && (tv ? <Tv size={28} /> : <Music size={28} />)}
        </div>
        <div className="rs-main">
          <div className="rs-name">{shortName(p, room, areaName)}</div>
          <div className="rs-state">{title}</div>
          {vol != null && !offline(p) && p.state !== 'off' && (
            <div className="rs-vol"><Volume2 size={20} />
              <Slider label={`${shortName(p, room, areaName)} volume`} value={vol}
                onCommit={(v) => call('media_player', 'volume_set', p.entity_id, { volume_level: v / 100 })} />
            </div>
          )}
        </div>
        <div className="rs-btns">
          {(p.state === 'playing' || p.state === 'paused') && (
            <button type="button" onClick={() => call('media_player', 'media_play_pause', p.entity_id)} aria-label="Play or pause">
              {playing ? <Pause size={26} /> : <Play size={26} />}
            </button>
          )}
          {tv && (
            <button type="button" onClick={() => call('media_player', p.state === 'off' ? 'turn_on' : 'turn_off', p.entity_id)} aria-label="Power"><Power size={24} /></button>
          )}
        </div>
      </div>
    );
  };

  const empty = !lights.length && !covers.length && !climates.length && !fans.length && !switches.length && !players.length && !cameras.length && !locks.length;

  return (
    <div className="rs-backdrop" onClick={onClose}>
      <div className="rs-sheet" ref={sheetRef} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={room.name}>
        <header className="rs-head">
          <div>
            <h2>{room.name}</h2>
            <div className="rs-sub">
              {sensors.map((s) => (
                <span key={s.entity_id}>{s.attributes.device_class === 'temperature' ? <Thermometer size={20} /> : null}
                  {Math.round(+s.state)}{s.attributes.device_class === 'temperature' ? '°' : '% humidity'}</span>
              ))}
              {lights.length > 0 && <span>{bulbs.length ? (bulbsOn ? (bulbs.length === 1 ? 'Light on' : `${bulbsOn} of ${bulbs.length} lights on`) : bulbs.length === 1 ? 'Light off' : 'Lights off') : anyLightOn ? 'Lights on' : 'Lights off'}</span>}
            </div>
          </div>
          <div className="rs-head-btns">
            {lights.length > 0 && (
              <button type="button" className={`rs-all ${anyLightOn ? 'on' : ''}`}
                onClick={() => call('light', anyLightOn ? 'turn_off' : 'turn_on', lightIds)}>
                {anyLightOn ? <LightbulbOff size={24} /> : <Lightbulb size={24} />}{anyLightOn ? 'All off' : 'All on'}
              </button>
            )}
            <button type="button" className="rs-close" onClick={onClose} aria-label="Close"><X size={32} /></button>
          </div>
        </header>

        <div className="rs-body">
          {climates.length > 0 && section('Climate', <Thermometer size={24} />, climates.map(climateCard))}
          {lightList.length > 0 && section('Lights', <Lightbulb size={24} />, (
            <div className="rs-grid lights">{roomColor && colorPanel(roomColor, 'All lights')}{lightList.map(lightRow)}</div>
          ), roomColor && <div className="rs-hd-btns">{paletteButton(roomColor, 'All lights', 'Color all')}</div>)}
          {covers.length > 0 && section('Shades', <Blinds size={24} />,
            <div className="rs-grid one">{coverList.map(coverRow)}</div>,
            coverGroup && covers.length > 1 ? (
              <div className="rs-hd-btns">
                <button type="button" onClick={() => call('cover', 'open_cover', coverGroup.entity_id)}><ChevronUp size={22} />Open all</button>
                <button type="button" onClick={() => call('cover', 'close_cover', coverGroup.entity_id)}><ChevronDown size={22} />Close all</button>
              </div>
            ) : undefined)}
          {fans.length > 0 && section('Fan', <Fan size={24} />, <div className="rs-grid">{fans.map(fanRow)}</div>)}
          {switches.length > 0 && section('Switches', <Power size={24} />, <div className="rs-grid">{switches.map(switchRow)}</div>)}
          {players.length > 0 && section('Speakers and TV', <Music size={24} />, <div className="rs-grid one">{players.map(playerRow)}</div>)}
          {cameras.length > 0 && section(cameras.length > 1 ? 'Cameras' : 'Camera', <Video size={24} />, (
            <div className="rs-cams">
              {cameras.map((c) => {
                const stream = cfg.camera_streams[c.entity_id];
                const snap = stream && wallScreen()
                  ? `http://localhost:${cfg.go2rtc_port}/api/frame.jpeg?src=${encodeURIComponent(stream)}&t=${opened}`
                  : null;
                return (
                  <button key={c.entity_id} type="button" className="rs-cam" onClick={() => onCamera(stream, c.entity_id, shortName(c, room, areaName))}>
                    {snap && <img src={snap} alt="" />}
                    <div className="rs-cam-label"><Video size={24} /><span>{shortName(c, room, areaName)} · watch live</span></div>
                  </button>
                );
              })}
            </div>
          ))}
          {locks.length > 0 && section('Door', <Lock size={24} />, (
            <div className="rs-grid">
              {locks.map((l) => (
                <button key={l.entity_id} type="button" className={`rs-row rs-switch ${l.state === 'unlocked' ? 'on unlocked' : ''}`} onClick={onDoor}>
                  <div className="rs-icon">{l.state === 'unlocked' ? <LockOpen size={30} /> : <Lock size={30} />}</div>
                  <div className="rs-main">
                    <div className="rs-name">{shortName(l, room, areaName)}</div>
                    <div className="rs-state">{l.state === 'locked' ? 'Locked' : l.state === 'unlocked' ? 'Unlocked' : l.state} · tap for the door camera</div>
                  </div>
                </button>
              ))}
            </div>
          ))}
          {empty && <div className="rs-empty">Nothing in Home Assistant is assigned to this room yet.</div>}
        </div>
      </div>
    </div>
  );
}
