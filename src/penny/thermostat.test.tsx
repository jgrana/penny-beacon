import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Thermostat, moveTarget, targetOf, targetText, thermostatLine } from './Thermostat';
import type { Hass, HassEntity } from './useParentHass';

const ent = (state: string, attributes: Record<string, unknown> = {}): HassEntity => ({
  entity_id: 'climate.x', state, last_changed: '', last_updated: '',
  attributes: { min_temp: 50, max_temp: 90, current_temperature: 71, temperature: 67, preset_mode: 'none', hvac_action: 'idle', ...attributes },
});

describe('thermostat', () => {
  it('knows what minus and plus move in each mode', () => {
    expect(targetOf(ent('heat'))).toEqual({ temperature: 67 });
    const both = targetOf(ent('heat_cool', { temperature: null, target_temp_low: 66, target_temp_high: 72 }))!;
    expect(targetText(moveTarget(both, 1, 50, 90))).toBe('67–73°');
    expect(targetOf(ent('off'))).toBeNull();
    expect(targetOf(ent('heat', { preset_mode: 'eco' }))).toBeNull();
    expect(moveTarget({ temperature: 90 }, 1, 50, 90)).toEqual({ temperature: 90 });
  });
  it('says what it is doing', () => {
    expect([ent('heat'), ent('heat', { hvac_action: 'heating' }), ent('off'), ent('unavailable'), ent('heat', { preset_mode: 'eco' })].map(thermostatLine))
      .toEqual(['Heat on', 'Heating', 'Off', 'Offline', 'Eco']);
  });

  describe('taps', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    it('adds up quick taps and sends one change', () => {
      const callService = vi.fn().mockResolvedValue(undefined);
      render(<Thermostat hass={{ states: { 'climate.x': ent('heat') }, callService } as unknown as Hass} entity="climate.x" onOpen={() => {}} />);
      for (let i = 0; i < 3; i++) fireEvent.click(screen.getByLabelText('Warmer'));
      expect(screen.getByText('70°')).toBeTruthy();
      expect(callService).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(callService.mock.calls).toEqual([['climate', 'set_temperature', { temperature: 70 }, { entity_id: 'climate.x' }]]);
    });
  });
});
