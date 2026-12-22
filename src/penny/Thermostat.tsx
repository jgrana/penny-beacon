/**
 * Penny fork: the thermostat on the home screen, beside Now playing. Minus and plus move the
 * target one degree; quick taps add up and go to the Nest as one change (it limits how often
 * it can be called). Tapping the rest opens the room sheet with the modes.
 */
import { useEffect, useRef, useState } from 'react';
import { Flame, Leaf, Minus, Plus, Snowflake, Thermometer } from 'lucide-react';
import type { Hass, HassEntity } from './useParentHass';

/** The part of a thermostat's state that minus and plus move. Null while it is off or in eco. */
export type Target = { temperature: number } | { target_temp_low: number; target_temp_high: number };

export function targetOf(c: HassEntity): Target | null {
  const a = c.attributes;
  if (c.state === 'off' || c.state === 'unavailable' || c.state === 'unknown' || a.preset_mode === 'eco') return null;
  if (typeof a.temperature === 'number') return { temperature: a.temperature };
  if (typeof a.target_temp_low === 'number' && typeof a.target_temp_high === 'number') {
    return { target_temp_low: a.target_temp_low, target_temp_high: a.target_temp_high };
  }
  return null;
}

/** Move the target by `by` degrees, staying inside what the thermostat accepts. */
export function moveTarget(t: Target, by: number, min: number, max: number): Target {
  if ('temperature' in t) return { temperature: Math.min(max, Math.max(min, t.temperature + by)) };
  if (t.target_temp_low + by < min || t.target_temp_high + by > max) return t;
  return { target_temp_low: t.target_temp_low + by, target_temp_high: t.target_temp_high + by };
}

export function targetText(t: Target): string {
  return 'temperature' in t ? `${Math.round(t.temperature)}°` : `${Math.round(t.target_temp_low)}–${Math.round(t.target_temp_high)}°`;
}

export function thermostatLine(c: HassEntity): string {
  const a = c.attributes;
  if (c.state === 'unavailable' || c.state === 'unknown') return 'Offline';
  if (a.preset_mode === 'eco') return 'Eco';
  if (c.state === 'off') return 'Off';
  if (a.hvac_action === 'heating' || a.hvac_action === 'preheating') return 'Heating';
  if (a.hvac_action === 'cooling') return 'Cooling';
  return ({ heat: 'Heat on', cool: 'Cool on', heat_cool: 'Auto' } as Record<string, string>)[c.state] || c.state;
}

const SEND_MS = 900;
const GIVE_UP_MS = 15000;

export function Thermostat({ hass, entity, onOpen }: { hass: Hass; entity: string; onOpen: () => void }) {
  const c = hass.states[entity];
  const live = c ? targetOf(c) : null;
  const [draft, setDraft] = useState<Target | null>(null);
  const sending = useRef<number | undefined>(undefined);
  const callService = useRef(hass.callService);
  callService.current = hass.callService;

  // Drop our number once the thermostat reports it, or if it never does.
  const same = !!draft && !!live && JSON.stringify(draft) === JSON.stringify(live);
  useEffect(() => {
    if (!draft) return undefined;
    if (same) { setDraft(null); return undefined; }
    const id = window.setTimeout(() => setDraft(null), GIVE_UP_MS);
    return () => window.clearTimeout(id);
  }, [draft, same]);
  useEffect(() => () => window.clearTimeout(sending.current), []);

  if (!c) return null;
  const a = c.attributes;
  const shown = draft || live;
  const step = (by: number) => {
    if (!shown) return;
    const next = moveTarget(shown, by, a.min_temp ?? 50, a.max_temp ?? 90);
    setDraft(next);
    window.clearTimeout(sending.current);
    sending.current = window.setTimeout(() => {
      callService.current('climate', 'set_temperature', { ...next }, { entity_id: entity })
        .catch((e) => { console.warn('Penny: thermostat', e); setDraft(null); });
    }, SEND_MS);
  };
  const line = thermostatLine(c);
  const Icon = line === 'Eco' ? Leaf : line === 'Heating' ? Flame : line === 'Cooling' ? Snowflake : Thermometer;

  return (
    <div className={`ph-card ph-thermo ${line.toLowerCase().split(' ')[0]}`}>
      <button type="button" className="in" onClick={onOpen} aria-label={`Thermostat: ${Math.round(a.current_temperature)} degrees inside, ${line}`}>
        <b>{typeof a.current_temperature === 'number' ? `${Math.round(a.current_temperature)}°` : '–'}</b>
        <span><em>Inside</em><i><Icon size={17} />{line}</i></span>
      </button>
      {shown ? (
        <div className="set">
          <button type="button" onClick={() => step(-1)} aria-label="Cooler"><Minus size={28} /></button>
          <div className={`val ${'temperature' in shown ? '' : 'two'}`}>{targetText(shown)}</div>
          <button type="button" onClick={() => step(1)} aria-label="Warmer"><Plus size={28} /></button>
        </div>
      ) : <button type="button" className="chg" onClick={onOpen}>Change</button>}
    </div>
  );
}
