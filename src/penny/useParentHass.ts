/**
 * Penny: borrow the Home Assistant frontend's own `hass` object.
 *
 * Beacon runs as an ingress panel, in an iframe on the same origin as the
 * Home Assistant frontend. The frontend's <home-assistant> element holds a
 * live `hass` object (states pushed over its websocket, callService, callWS,
 * callApi) for the signed-in user. Using it means the Penny home sees state
 * changes instantly and acts with that user's own permissions, instead of
 * going through Beacon's polling proxy.
 *
 * Returns null outside Home Assistant (phone app, standalone Docker), where
 * the Penny home falls back to Beacon's regular dashboard.
 */
import { useEffect, useRef, useState } from 'react';

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
}

export interface HassRegistryEntity {
  entity_id: string;
  area_id?: string | null;
  device_id?: string | null;
  hidden?: boolean;
  entity_category?: string | null;
  name?: string | null;
}

export interface Hass {
  states: Record<string, HassEntity>;
  /** Registries the frontend keeps in memory (HA 2023.11+). */
  entities?: Record<string, HassRegistryEntity>;
  devices?: Record<string, { id: string; area_id?: string | null; name?: string | null; name_by_user?: string | null }>;
  areas?: Record<string, { area_id: string; name: string }>;
  callService: (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
  ) => Promise<unknown>;
  callWS: <T = any>(msg: Record<string, unknown>) => Promise<T>;
  callApi: <T = any>(method: string, path: string, body?: unknown) => Promise<T>;
  connection: {
    subscribeEvents: (cb: (event: { data: any }) => void, eventType: string) => Promise<() => void>;
    subscribeMessage: (
      cb: (msg: any) => void,
      msg: Record<string, unknown>,
    ) => Promise<() => void>;
  };
}

function findHass(): Hass | null {
  try {
    if (window.parent === window) return null;
    const el = window.parent.document.querySelector('home-assistant') as (Element & { hass?: Hass }) | null;
    return el?.hass ?? null;
  } catch {
    // Cross-origin parent: not inside Home Assistant's frontend.
    return null;
  }
}

/** The parent frontend's `hass`, refreshed when its states change. */
export function useParentHass(pollMs = 1000): Hass | null {
  const [hass, setHass] = useState<Hass | null>(() => findHass());

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = findHass();
      setHass((prev) => (prev === next ? prev : next));
    }, pollMs);
    return () => window.clearInterval(id);
  }, [pollMs]);

  return hass;
}

/** True once, at startup, if this page sits inside Home Assistant's frontend. */
export function insideHomeAssistant(): boolean {
  return findHass() !== null;
}

/** The Browser Mod browser id of the screen this page is on, if any. */
export function browserModId(): string | null {
  try {
    const bm = (window.parent as any).browser_mod;
    return bm?.browserID ?? null;
  } catch {
    return null;
  }
}

/**
 * Penny fork: Home Assistant can steer this screen with the event `penny_open`
 * ({view, recipe?, browser_id?}). With browser_id set, only that Browser Mod browser
 * (the wall is haos_kiosk) reacts.
 */
export function usePennyOpen(hass: Hass | null, onOpen: (data: { view: string; recipe?: string; id?: string; auto?: boolean; emoji?: string }) => void) {
  const conn = hass?.connection;
  // Always call the latest handler (the subscription is made once per connection).
  const handler = useRef(onOpen);
  handler.current = onOpen;
  useEffect(() => {
    if (!conn) return undefined;
    let unsub: (() => void) | null = null;
    let gone = false;
    conn.subscribeEvents((ev) => {
      const d = ev.data || {};
      const target = d.browser_id;
      if (target && target !== browserModId()) return;
      if (typeof d.view === 'string') handler.current({
          view: d.view, recipe: typeof d.recipe === 'string' ? d.recipe : undefined,
          id: typeof d.id === 'string' ? d.id : undefined, auto: d.auto === true,
          emoji: typeof d.emoji === 'string' && d.emoji ? d.emoji.slice(0, 12) : undefined,
        });
    }, 'penny_open').then((u) => { if (gone) u(); else unsub = u; }).catch(() => { /* not allowed for this user */ });
    return () => { gone = true; if (unsub) unsub(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn]);
}
