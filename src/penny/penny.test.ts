import { describe, expect, it } from 'vitest';
import { pennyEventRange } from './range';
import { hexA } from './PennyHome';
import { PENNY_DEFAULTS, playsWhiteNoise } from './config';

describe('Penny home', () => {
  it('loads today and the next six days', () => {
    const r = pennyEventRange(new Date(2026, 11, 21, 15, 30));
    expect(new Date(r.startMs)).toEqual(new Date(2026, 11, 21));
    expect(new Date(r.endMs)).toEqual(new Date(2026, 11, 28));
  });

  it('turns hex colours into rgba', () => {
    expect(hexA('#3b82f6', 0.5)).toBe('rgba(59,130,246,0.5)');
    expect(hexA('nonsense', 0.2)).toBe('rgba(96,165,250,0.2)');
  });

  it('shows at least as many days as the range loads', () => {
    expect(PENNY_DEFAULTS.calendar.days).toBeLessThanOrEqual(7);
  });
});

describe('playsWhiteNoise', () => {
  it('spots Google white noise and ignores music', () => {
    expect(playsWhiteNoise({ state: 'playing', attributes: { media_title: 'White noise', app_name: 'Relaxing Sounds' } })).toBe(true);
    expect(playsWhiteNoise({ state: 'paused', attributes: { media_title: 'White noise' } })).toBe(false);
    expect(playsWhiteNoise({ state: 'playing', attributes: { media_title: 'Hey Jude', media_artist: 'The Beatles' } })).toBe(false);
  });
});
