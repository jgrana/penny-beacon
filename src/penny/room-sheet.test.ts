import { describe, expect, it } from 'vitest';
import { roomEntities } from './RoomSheet';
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
