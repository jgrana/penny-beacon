/**
 * Penny home: the camera tiles. While somebody is at the wall the pictures follow each other every few seconds;
 * otherwise a new one comes now and then.
 *
 * Google allows about 100 stream starts an hour for each Nest camera, and every single snapshot is a start (and a
 * stop). So while somebody is there, one stream per camera is kept open and the snapshots come out of that: a new one
 * with each full picture in the video, about every 4 seconds.
 */
import { useEffect, useRef, useState } from 'react';
import { BellRing, Cctv } from 'lucide-react';
import type { PennyConfig } from './config';
import type { Hass, HassEntity } from './useParentHass';

type Camera = PennyConfig['cameras'][number];

/** Somebody touched the wall this short ago: they may be looking. */
export const NEAR_MS = 2 * 60000;
const GO2RTC_APP = 'a889bffc_go2rtc';

/** How long until the next picture. `held` = the stream is open, so asking again costs nothing. */
export function nextIn(c: { door?: boolean }, s: { near: boolean; held: boolean; night: boolean; failed: boolean }, cfg: Pick<PennyConfig, 'nest_refresh_min' | 'door_refresh_min' | 'night_refresh_min'>): number {
  if (s.failed) return s.near ? 20000 : 120000;
  if (s.night && !s.near) return cfg.night_refresh_min * 60000;
  if (!s.near) return (c.door ? cfg.door_refresh_min : cfg.nest_refresh_min) * 60000;
  // Each picture of the front door opens the station's stream, and it only has a few to give away.
  if (c.door) return 15000;
  return s.held ? 400 : 60000;
}

export function onWallScreen() {
  // Nest snapshots come from go2rtc's API, which only listens on the Pi itself.
  try {
    return /^(localhost|127\.0\.0\.1)$/.test(window.parent.location.hostname);
  } catch {
    return /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  }
}

/** Is somebody at the wall? True from a touch until two minutes after the last one. */
export function useNear(): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    let id = 0;
    const touch = () => {
      setNear(true);
      window.clearTimeout(id);
      id = window.setTimeout(() => setNear(false), NEAR_MS);
    };
    let top: Window = window;
    try { if (window.parent.document) top = window.parent; } catch { /* another site around us */ }
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('touchstart', touch, true);
    if (top !== window) top.addEventListener('pointerdown', touch, true);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('touchstart', touch, true);
      if (top !== window) top.removeEventListener('pointerdown', touch, true);
    };
  }, []);
  return near;
}

/** Keeps go2rtc's stream of one camera open. The video itself is thrown away. */
function hold(address: string, onChange: (open: boolean) => void): () => void {
  const ws = new WebSocket(address);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(JSON.stringify({ type: 'mse', value: 'avc1.640029,avc1.64002A,avc1.640033,hvc1.1.6.L153.B0' }));
  ws.onmessage = (e) => { if (typeof e.data !== 'string') { ws.onmessage = null; onChange(true); } };
  ws.onclose = () => onChange(false);
  return () => { ws.onclose = null; ws.onmessage = null; ws.close(); };
}

function ago(ms: number, now: number) {
  const s = Math.round((now - ms) / 1000);
  if (s < 15) return '';
  if (s < 60) return `${Math.round(s / 5) * 5} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

function Tile({ c, st, cfg, near, night, streams, delay, onOpen }: {
  c: Camera; st: (id?: string) => HassEntity | undefined; cfg: PennyConfig; near: boolean; night: boolean; streams: string | null; delay: number; onOpen: () => void;
}) {
  const wall = onWallScreen();
  // The new picture loads out of sight and then comes on top of the old one, which stays under it: the wall's browser says a picture is
  // loaded before it can paint it, and for that moment there would be nothing.
  const [under, setUnder] = useState<string | null>(null);
  const [front, setFront] = useState<{ src: string; at: number } | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [held, setHeld] = useState(false);
  const failed = useRef(false);
  const asked = useRef(0); // when the last picture was asked for or came
  const latest = useRef(st);
  latest.current = st;
  const stream = wall && !c.door ? c.stream : undefined;

  useEffect(() => {
    if (!near || !stream || !streams) return undefined;
    let close = () => {};
    const id = window.setTimeout(() => { close = hold(`${streams}${encodeURIComponent(stream)}`, setHeld); }, delay);
    return () => { window.clearTimeout(id); close(); setHeld(false); };
  }, [near, stream, streams, delay]);

  useEffect(() => {
    if (back) {
      // An answer that never comes must not stop the tile for good.
      const id = window.setTimeout(() => { failed.current = true; asked.current = Date.now(); setBack(null); }, 25000);
      return () => window.clearTimeout(id);
    }
    const wait = asked.current ? nextIn(c, { near, held, night, failed: failed.current }, cfg) : delay;
    const id = window.setTimeout(() => {
      const t = Date.now();
      const token = c.door ? latest.current(c.entity)?.attributes.access_token : null;
      asked.current = t;
      if (token) setBack(`/api/camera_proxy/${c.entity}?token=${token}&t=${t}`);
      else if (stream) setBack(`http://localhost:${cfg.go2rtc_port}/api/frame.jpeg?src=${encodeURIComponent(stream)}&t=${t}`);
      else if (c.door) { failed.current = true; setNow(t); }
    }, Math.max(0, asked.current + wait - Date.now()));
    return () => window.clearTimeout(id);
  }, [back, near, held, night, c, cfg, stream, delay, now]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <button type="button" className="ph-cam" onClick={onOpen}>
      <div className="ph">{c.door ? <BellRing size={52} /> : <Cctv size={52} />}</div>
      {under && under !== front?.src && <img key={under} alt="" src={under} />}
      {front && <img key={front.src} alt="" src={front.src} />}
      {back && back !== front?.src && (
        <img key={back} className="next" alt="" src={back}
          onLoad={() => { failed.current = false; asked.current = Date.now(); setUnder(front?.src ?? null); setFront({ src: back, at: Date.now() }); setBack(null); setNow(Date.now()); }}
          onError={() => { failed.current = true; asked.current = Date.now(); setBack(null); }} />
      )}
      <div className="tag">{c.name}</div>
      <div className="age">{front ? ago(front.at, now) : (!c.door && !wall ? 'Live view on the wall' : '')}</div>
      <div className="live"><i />Live</div>
    </button>
  );
}

export function Cameras({ hass, cfg, st, onOpen }: { hass: Hass; cfg: PennyConfig; st: (id?: string) => HassEntity | undefined; onOpen: (c: Camera) => void }) {
  const near = useNear();
  const [streams, setStreams] = useState<string | null>(null);
  const nest = cfg.cameras.some((c) => c.stream);
  // go2rtc's address behind Home Assistant's app proxy, like the live view uses.
  useEffect(() => {
    if (!nest || !near || streams || !onWallScreen()) return;
    hass.callWS<{ ingress_url: string }>({ type: 'supervisor/api', endpoint: `/addons/${GO2RTC_APP}/info`, method: 'get' })
      .then((app) => setStreams(`ws://${window.parent.location.host}${app.ingress_url.replace(/\/$/, '')}/api/ws?src=`))
      .catch((e) => console.warn('Penny: cameras stay slow', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nest, near, streams]);
  return (
    <div className="ph-cams">
      {cfg.cameras.map((c, i) => (
        // One stream starts at a time.
        <Tile key={c.name} c={c} st={st} cfg={cfg} near={near} night={st('schedule.penny_night')?.state === 'on'} streams={streams} delay={c.door ? 0 : i * 2000} onOpen={() => onOpen(c)} />
      ))}
    </div>
  );
}
