import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { colorKind, currentChoice, kelvinFor } from './LightColor';
import { RoomSheet } from './RoomSheet';
import { PENNY_DEFAULTS } from './config';
import type { Hass } from './useParentHass';

const light = (id: string, attributes: Record<string, unknown>, state = 'on') =>
  ({ entity_id: id, state, attributes, last_changed: '', last_updated: '' });
const HUE = { supported_color_modes: ['color_temp', 'xy'], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 };

afterEach(cleanup);

describe('what a light can do', () => {
  it('tells color bulbs, white bulbs and dimmers apart', () => {
    expect(colorKind(light('light.a', HUE))).toBe('color');
    expect(colorKind(light('light.a', { supported_color_modes: ['color_temp'] }))).toBe('white');
    expect(colorKind(light('light.a', { supported_color_modes: ['brightness'] }))).toBeNull();
    expect(colorKind(light('light.a', {}, 'unavailable'))).toBeNull();
  });
  it('keeps whites within the bulb and names the current choice', () => {
    const l = light('light.a', { ...HUE, max_color_temp_kelvin: 6000, color_mode: 'color_temp', color_temp_kelvin: 6000 });
    expect(kelvinFor(l, 6500)).toBe(6000);
    expect(currentChoice(l)).toBe('Daylight');
    expect(currentChoice(light('light.a', { ...HUE, color_mode: 'xy', hs_color: [357, 96] }))).toBe('Red');
    expect(currentChoice(light('light.a', { ...HUE, color_mode: 'xy', hs_color: [357, 96] }, 'off'))).toBeNull();
  });
});

describe('colors in the room sheet', () => {
  const open = (lights: ReturnType<typeof light>[]) => {
    const callService = vi.fn().mockResolvedValue(undefined);
    const hass = {
      states: Object.fromEntries(lights.map((l) => [l.entity_id, l])),
      entities: Object.fromEntries(lights.map((l) => [l.entity_id, { entity_id: l.entity_id, area_id: 'hallway' }])),
      callService,
    } as unknown as Hass;
    const room = PENNY_DEFAULTS.rooms.find((r) => r.name === 'Hallway')!;
    render(<RoomSheet hass={hass} cfg={PENNY_DEFAULTS} room={room} onClose={() => {}} onCamera={() => {}} onDoor={() => {}} />);
    return callService;
  };

  it('sets one light, the whole room, and any color from the slider', () => {
    const calls = open([
      light('light.hallway_hallway', { ...HUE, friendly_name: 'Hallway', entity_id: ['light.hallway_1', 'light.hallway_2'] }),
      light('light.hallway_1', { ...HUE, friendly_name: 'Hallway 1' }),
      light('light.hallway_2', { ...HUE, friendly_name: 'Hallway 2' }),
    ]);
    fireEvent.click(screen.getByLabelText('Light 1 color'));
    fireEvent.click(screen.getByLabelText('Blue'));
    expect(calls).toHaveBeenLastCalledWith('light', 'turn_on', { hs_color: [235, 100] }, { entity_id: 'light.hallway_1' });
    fireEvent.click(screen.getByLabelText('All lights color'));
    fireEvent.click(screen.getByLabelText('Warm white'));
    expect(calls).toHaveBeenLastCalledWith('light', 'turn_on', { color_temp_kelvin: 2700 }, { entity_id: 'light.hallway_hallway' });
    const slider = screen.getByLabelText('All lights any color');
    fireEvent.change(slider, { target: { value: '90' } });
    fireEvent.pointerUp(slider);
    expect(calls).toHaveBeenLastCalledWith('light', 'turn_on', { hs_color: [90, 100] }, { entity_id: 'light.hallway_hallway' });
  });

  it('offers nothing on plain dimmers', () => {
    open([light('light.hallway_1', { supported_color_modes: ['brightness'], friendly_name: 'Hallway 1' })]);
    expect(screen.queryByLabelText(/ color$/)).toBeNull();
  });
});
