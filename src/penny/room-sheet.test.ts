import { describe, expect, it } from 'vitest';
import { roomEntities, roomExtras } from './RoomSheet';
import { PENNY_DEFAULTS } from './config';
import type { Hass } from './useParentHass';

const st = (id: string) => ({ entity_id: id, state: 'on', attributes: {}, last_changed: '', last_updated: '' });

describe('room sheet entities', () => {
  it('takes the area through the entity or its device, skips hidden and helper entities', () => {
    const hass = {
      states: Object.fromEntries([
        'light.master_bedroom_johns_light', 'light.master_bedroom_stephs_light', 'cover.bedroom_shades',
        'switch.bedroom_shades', 'light.kitchen', 'sensor.bedroom_battery', 'light.hidden_one',
      ].map((id) => [id, st(id)])),
      entities: {
        'light.master_bedroom_johns_light': { entity_id: 'light.master_bedroom_johns_light', area_id: 'master_bedroom' },
        'light.master_bedroom_stephs_light': { entity_id: 'light.master_bedroom_stephs_light', device_id: 'd1' },
        'cover.bedroom_shades': { entity_id: 'cover.bedroom_shades', area_id: 'master_bedroom' },
        'switch.bedroom_shades': { entity_id: 'switch.bedroom_shades', area_id: 'master_bedroom' },
        'light.kitchen': { entity_id: 'light.kitchen', area_id: 'kitchen' },
        'sensor.bedroom_battery': { entity_id: 'sensor.bedroom_battery', area_id: 'master_bedroom', entity_category: 'diagnostic' },
        'light.hidden_one': { entity_id: 'light.hidden_one', area_id: 'master_bedroom', hidden: true },
      },
      devices: { d1: { id: 'd1', area_id: 'master_bedroom' } },
      areas: { master_bedroom: { area_id: 'master_bedroom', name: 'Master Bedroom' } },
    } as unknown as Hass;
    const bedroom = PENNY_DEFAULTS.rooms.find((r) => r.name === 'Bedroom')!;
    expect(roomEntities(hass, PENNY_DEFAULTS, bedroom).sort()).toEqual([
      'cover.bedroom_shades', 'light.master_bedroom_johns_light', 'light.master_bedroom_stephs_light',
    ]);
  });
});

describe('what a room tile shows', () => {
  const hass = (states: Record<string, [string, Record<string, unknown>?]>) => ({
    states: Object.fromEntries(Object.entries(states).map(([id, [state, attributes = {}]]) => [id, { ...st(id), state, attributes }])),
  }) as unknown as Hass;
  const show = (h: Hass) => roomExtras(h, PENNY_DEFAULTS, Object.keys(h.states)).map((e) => `${e.label}${e.on ? '*' : ''}`);

  it('names each kind once and marks what is open, on or playing', () => {
    expect(show(hass({
      'light.living_room': ['on'], 'cover.living_room_1': ['closed'], 'cover.living_room_2': ['open'],
      'media_player.living_room_tv': ['off'], 'media_player.living_room_soundbar': ['playing'], 'camera.living_room_living_room': ['streaming'],
    }))).toEqual(['Shades*', 'TV*', 'Camera']);
  });
  it('shows the temperature, white noise and the fan', () => {
    expect(show(hass({ 'climate.hallway_hallway': ['heat', { current_temperature: 70.6, hvac_action: 'idle' }] }))).toEqual(['71°']);
    expect(show(hass({ 'input_boolean.nursery_white_noise': ['on'], 'fan.office_fan': ['off'] }))).toEqual(['Fan', 'Noise*']);
  });
  it('is empty for a room with only lights', () => {
    expect(show(hass({ 'light.kitchen': ['on'], 'sensor.kitchen_temperature': ['70'] }))).toEqual([]);
  });
});

describe('a Google display', () => {
  it('is a speaker on the tile, although Home Assistant calls it a TV', () => {
    const id = 'media_player.kitchen_display';
    const hass = { states: { [id]: { entity_id: id, state: 'idle', attributes: { device_class: 'tv' } } } } as never;
    expect(roomExtras(hass, PENNY_DEFAULTS, [id])).toEqual([{ kind: 'speaker', label: 'Speaker', on: false }]);
  });
});
