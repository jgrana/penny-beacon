/**
 * Penny home: the color picker for one light (or a room's group) in the room sheet.
 * Four whites, ten colors and a rainbow slider for everything in between. What a light
 * offers comes from what Home Assistant says it can do, so plain dimmers get nothing.
 */
import type { HassEntity } from './useParentHass';
import { Slider } from './RoomSheet';

const COLOR_MODES = ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'];
const modesOf = (l: HassEntity): string[] => l.attributes.supported_color_modes || [];

/** 'color' = any color, 'white' = only warmer and cooler white, null = neither. */
export function colorKind(l: HassEntity): 'color' | 'white' | null {
  const modes = modesOf(l);
  if (modes.some((m) => COLOR_MODES.includes(m))) return 'color';
  return modes.includes('color_temp') ? 'white' : null;
}

export const WHITES = [
  { name: 'Candle', kelvin: 2200, css: '#ffb765' },
  { name: 'Warm white', kelvin: 2700, css: '#ffd6a0' },
  { name: 'Bright white', kelvin: 4000, css: '#fff0dc' },
  { name: 'Daylight', kelvin: 6500, css: '#e3ecff' },
];

export const COLORS: { name: string; hs: [number, number] }[] = [
  { name: 'Red', hs: [0, 100] },
  { name: 'Orange', hs: [25, 100] },
  { name: 'Yellow', hs: [50, 100] },
  { name: 'Green', hs: [120, 100] },
  { name: 'Turquoise', hs: [175, 100] },
  { name: 'Light blue', hs: [205, 80] },
  { name: 'Blue', hs: [235, 100] },
  { name: 'Purple', hs: [275, 100] },
  { name: 'Pink', hs: [310, 70] },
  { name: 'Rose', hs: [345, 60] },
];

/** Keep a white within what the bulb can do. */
export function kelvinFor(l: HassEntity, kelvin: number): number {
  const { min_color_temp_kelvin: min, max_color_temp_kelvin: max } = l.attributes;
  return Math.min(max ?? kelvin, Math.max(min ?? kelvin, kelvin));
}

/** The name of the choice the light shows now, if it is one of ours. Bulbs report colors slightly off. */
export function currentChoice(l: HassEntity): string | null {
  const a = l.attributes;
  if (l.state !== 'on') return null;
  if (a.color_mode === 'color_temp') {
    const k = a.color_temp_kelvin;
    return (k && WHITES.find((w) => Math.abs(kelvinFor(l, w.kelvin) - k) <= k * 0.04)?.name) || null;
  }
  if (!COLOR_MODES.includes(a.color_mode) || !a.hs_color) return null;
  const [h, s] = a.hs_color;
  return COLORS.find((c) => {
    const d = Math.abs(c.hs[0] - h) % 360;
    return Math.min(d, 360 - d) <= 6 && Math.abs(c.hs[1] - s) <= 12;
  })?.name ?? null;
}

/** The light's color right now, for its palette button. */
export function shownColor(l: HassEntity): string | undefined {
  const rgb = l.attributes.rgb_color;
  return l.state === 'on' && Array.isArray(rgb) ? `rgb(${rgb.join(', ')})` : undefined;
}

export function LightColorPanel({ light, name, onPick }: {
  light: HassEntity; name: string; onPick: (data: Record<string, unknown>) => void;
}) {
  const now = currentChoice(light);
  const { color_mode: mode, hs_color: hs } = light.attributes;
  const swatch = (label: string, css: string, data: Record<string, unknown>) => (
    <button key={label} type="button" className={`rs-swatch ${now === label ? 'active' : ''}`} style={{ background: css }}
      aria-label={label} aria-pressed={now === label} onClick={() => onPick(data)} />
  );
  return (
    <div className="rs-color" role="group" aria-label={`${name} color`}>
      <div className="rs-name">{name}{now && <span className="rs-color-now">{now}</span>}</div>
      <div className="rs-swatches">
        {WHITES.map((w) => swatch(w.name, w.css, { color_temp_kelvin: kelvinFor(light, w.kelvin) }))}
        {colorKind(light) === 'color' && COLORS.map((c) => swatch(c.name, `hsl(${c.hs[0]}, ${c.hs[1]}%, 58%)`, { hs_color: c.hs }))}
      </div>
      {colorKind(light) === 'color' && (
        <div className="rs-hue">
          <Slider label={`${name} any color`} min={0} max={359} value={COLOR_MODES.includes(mode) && hs ? Math.round(hs[0]) % 360 : 0}
            onCommit={(h) => onPick({ hs_color: [h, 100] })} />
        </div>
      )}
    </div>
  );
}
