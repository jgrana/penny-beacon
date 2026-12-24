import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { countdown, feelsLike, inches, moods, official, songPosition, spokenDuration, stepMinutes, timerViews, weatherLine, type Hour } from './screens';
import { TimerScreen, TimerSheet } from './TimerScreen';
import { MusicScreen } from './MusicScreen';
import type { Hass } from './useParentHass';

const T0 = new Date('2026-12-24T12:00:00').getTime();
const hrs = (conds: string[]): Hour[] => conds.map((condition, i) => ({ datetime: new Date(T0 + i * 3600000).toISOString(), condition, temperature: 60 }));

describe('timers', () => {
  it('counts down, soonest first, and knows how much is left of the whole', () => {
    const v = timerViews([
      { id: 'a', name: 'oven', expires: new Date(T0 + 600000).toISOString(), created_at: new Date(T0 - 600000).toISOString() },
      { id: 'b', name: '', expires: new Date(T0 + 65000).toISOString() },
    ], T0);
    expect(v.map((t) => [t.name, t.text, t.frac])).toEqual([['Timer', '1:05', 1], ['Oven', '10:00', 0.5]]);
  });
  it('speaks and steps in ways that make sense', () => {
    expect(countdown(3725)).toBe('1:02:05');
    expect(spokenDuration(3660)).toBe('1 hour 1 minute');
    expect([stepMinutes(12, 1), stepMinutes(20, 1), stepMinutes(20, -1), stepMinutes(60, 1), stepMinutes(75, -1), stepMinutes(1, -1)]).toEqual([13, 25, 19, 75, 60, 1]);
  });
});

describe('weather in words', () => {
  it('says when the rain stops, and is honest about umbrellas in the wind', () => {
    expect(weatherLine(hrs(['rainy', 'rainy', 'cloudy', 'rainy', 'cloudy', 'cloudy']), 60, 5)).toBe('Rain until about 4 PM. Take an umbrella. A light jacket is enough.');
    expect(weatherLine(hrs(['rainy', 'rainy']), 59, 25)).toBe('Rain for the rest of the day. Too windy for an umbrella: take a raincoat.');
  });
  it('sees rain and snow coming, and says when it stays dry', () => {
    expect(weatherLine(hrs(['cloudy', 'cloudy', 'cloudy', 'rainy']), 70)).toBe('Dry now, rain from about 3 PM. Take an umbrella. No jacket needed.');
    expect(weatherLine(hrs(['snowy', 'cloudy', 'cloudy']), 24)).toBe('Snow until about 1 PM. Boots on. Heavy coat, hat and gloves.');
    expect(weatherLine(hrs(['sunny', 'cloudy']), 70)).toBe('Staying dry. No jacket needed.');
  });
  it('knows wind chill and small amounts of rain', () => {
    expect(feelsLike(20, 20)).toBe(4);
    expect(feelsLike(59, 25, 96)).toBe(59);
    expect([inches(0.18), inches(0), inches(1.24)]).toEqual(['.18', '', '1.2']);
  });
});

describe('music', () => {
  it('only takes playlists Spotify makes, and Christmas in season', () => {
    expect(official([{ name: 'Dinner Jazz', uri: 'spotify://playlist/16QguuMuZbad' }, { name: 'Dinner Jazz', uri: 'spotify://playlist/37i9dQZF1DWU6' }])?.uri).toContain('37i9');
    expect(moods(new Date(2026, 11, 24)).some((m) => m.key === 'xmas')).toBe(true);
    expect(moods(new Date(2026, 5, 1)).some((m) => m.key === 'xmas')).toBe(false);
  });
  it('keeps the song moving between reports', () => {
    const a = { media_position: 30, media_duration: 100, media_position_updated_at: new Date(T0).toISOString() };
    expect(songPosition(a, true, T0 + 10000)).toBe(40);
    expect(songPosition(a, false, T0 + 10000)).toBe(30);
  });
});

const st = (entity_id: string, state: string, attributes = {}) => ({ entity_id, state, attributes, last_changed: '', last_updated: '' });
describe('the screens', () => {
  it('sets a named timer, and adds time without ever dropping the old one first', async () => {
    const calls: string[] = [];
    const callWS = vi.fn(async (m: any) => { calls.push(`${m.service} ${m.service_data.time || m.service_data.timer_id} ${m.service_data.name || ''}`.trim()); return { response: { timer_id: 'new' } }; });
    const hass = { states: { 'sensor.kitchen': st('sensor.kitchen', '', { timers: [{ id: 'old', name: 'oven', expires: new Date(Date.now() + 120500).toISOString() }] }) }, callWS } as unknown as Hass;
    render(<TimerScreen hass={hass} />);
    fireEvent.click(screen.getByText('Pasta'));
    fireEvent.click(screen.getByLabelText('10 minutes'));
    await waitFor(() => expect(calls).toEqual(['set_timer 10 minutes pasta']));
    fireEvent.click(screen.getByText('+1 min'));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[1]).toMatch(/^set_timer 3 minutes.* oven$/);
    expect(calls[2]).toBe('cancel_timer old');
  });
  it('opens a running timer in a panel, which closes once it is cancelled', async () => {
    const mk = (timers: object[]) => ({ states: { 'sensor.kitchen': st('sensor.kitchen', '', { timers }) }, callWS } as unknown as Hass);
    const callWS = vi.fn(async (_m: any) => ({ response: {} }));
    const onClose = vi.fn();
    const { rerender } = render(<TimerSheet hass={mk([{ id: 't1', name: 'tea', expires: new Date(Date.now() + 90000).toISOString() }])} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Cancel Tea'));
    expect(callWS.mock.calls[0][0]).toMatchObject({ service: 'cancel_timer', service_data: { timer_id: 't1' } });
    expect(onClose).not.toHaveBeenCalled();
    rerender(<TimerSheet hass={mk([])} onClose={onClose} />);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 2500 });
  });
  it('moves the music to another speaker instead of starting a second stream', () => {
    const callService = vi.fn(async () => ({}));
    const hass = { states: {
      'media_player.kitchen_display_music': st('media_player.kitchen_display_music', 'playing', { media_title: 'Song', volume_level: 0.4 }),
      'media_player.bedroom_display_music': st('media_player.bedroom_display_music', 'idle', { volume_level: 0.3 }),
    }, callService, callWS: vi.fn(async () => []) } as unknown as Hass;
    render(<MusicScreen hass={hass} />);
    fireEvent.click(screen.getByText('Bedroom'));
    expect(callService).toHaveBeenCalledWith('music_assistant', 'transfer_queue', { source_player: 'media_player.kitchen_display_music', auto_play: true }, { entity_id: 'media_player.bedroom_display_music' });
  });
});
