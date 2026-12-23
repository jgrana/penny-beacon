/**
 * Penny: taps on lights, fans and switches show at once and stay put.
 *
 * Returns the same `hass`, except that something just switched from this screen reads as what
 * was asked for until Home Assistant reports it (or HOLD_MAX passes, when the truth wins).
 * Used by the room tiles and the room sheet, so both always agree.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Hass } from './useParentHass';

type OnOff = 'on' | 'off';
export interface Tap { want: OnOff; at: number }

const DOMAINS = new Set(['light', 'fan', 'switch', 'input_boolean']);
/** Late reports from an earlier tap can arrive for a moment, so never let go sooner than this. */
export const HOLD_MIN = 1500;
/** No answer by now: show what Home Assistant says. */
export const HOLD_MAX = 8000;

/** The taps still waiting for Home Assistant. Same object back when nothing changed. */
export function stillWaiting(taps: Record<string, Tap>, states: Hass['states'], now: number): Record<string, Tap> {
  const left = Object.entries(taps).filter(([id, t]) => {
    const age = now - t.at;
    return age < HOLD_MIN || (age < HOLD_MAX && states[id]?.state !== t.want);
  });
  return left.length === Object.keys(taps).length ? taps : Object.fromEntries(left);
}

/** Home Assistant's states with the waiting taps laid over them. Offline things stay offline. */
export function withTaps(states: Hass['states'], taps: Record<string, Tap>): Hass['states'] {
  const out = { ...states };
  for (const [id, t] of Object.entries(taps)) {
    const s = states[id];
    if (s && (s.state === 'on' || s.state === 'off') && s.state !== t.want) out[id] = { ...s, state: t.want };
  }
  return out;
}

export function useTapped(hass: Hass): Hass {
  const [taps, setTaps] = useState<Record<string, Tap>>({});
  const live = useRef(hass);
  live.current = hass;
  const tapsRef = useRef(taps);
  tapsRef.current = taps;

  const waiting = Object.keys(taps).length > 0;
  useEffect(() => {
    if (!waiting) return undefined;
    const id = window.setInterval(() => setTaps((t) => stillWaiting(t, live.current.states, Date.now())), 250);
    return () => window.clearInterval(id);
  }, [waiting]);

  const callService = useCallback<Hass['callService']>((domain, service, data, target) => {
    const ids = ([] as unknown[]).concat(target?.entity_id ?? []).filter((x): x is string => typeof x === 'string');
    if (!DOMAINS.has(domain) || !ids.length || !['toggle', 'turn_on', 'turn_off'].includes(service)) {
      return live.current.callService(domain, service, data, target);
    }
    const at = Date.now();
    const shown = (id: string) => tapsRef.current[id]?.want ?? live.current.states[id]?.state;
    const wants = ids.map((id): [string, Tap] => [id, {
      at, want: service === 'turn_on' ? 'on' : service === 'turn_off' ? 'off' : shown(id) === 'on' ? 'off' : 'on',
    }]);
    tapsRef.current = { ...tapsRef.current, ...Object.fromEntries(wants) };
    setTaps((t) => ({ ...t, ...Object.fromEntries(wants) }));
    // Ask for the state the person saw themselves choose, not "the other one": a second tap can't undo the wrong thing.
    const ask = service === 'toggle' && wants.length === 1 ? `turn_${wants[0][1].want}` : service;
    return live.current.callService(domain, ask, data, target).catch((e: unknown) => {
      setTaps((t) => Object.fromEntries(Object.entries(t).filter(([id, x]) => !(ids.includes(id) && x.at === at))));
      throw e;
    });
  }, []);

  return useMemo(() => ({ ...hass, states: waiting ? withTaps(hass.states, taps) : hass.states, callService }), [hass, taps, waiting, callService]);
}
