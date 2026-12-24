import { expect, it } from 'vitest';
import { cardLine, playLabel, type PlexItem } from './plex';

const film: PlexItem = { id: '1', type: 'movie', title: 'A', year: 2017, minutes: 104, seen: false };
const ep: PlexItem = { id: '3', type: 'episode', title: 'C', season: 2, episode: 3, minutes: 24, seen: false };

it('says what is left, or what it is', () => {
  expect(cardLine(film)).toBe('2017 · 104 min');
  expect(cardLine({ ...film, left_minutes: 75 })).toBe('1 h 15 min left');
  expect(cardLine({ id: '2', type: 'show', title: 'B', seen: false, episodes: 10, left: 1 })).toBe('1 episode left');
  expect(cardLine({ id: '2', type: 'show', title: 'B', seen: false, episodes: 10, left: 10 })).toBe('10 episodes');
  expect(cardLine(ep)).toBe('Season 2, episode 3');
});
it('says what the big button plays', () => {
  expect(playLabel(film)).toBe('Play on the TV');
  expect(playLabel({ ...film, progress: 0.4 })).toBe('Continue');
  expect(playLabel({ id: '2', type: 'show', title: 'B', seen: false, next: ep })).toBe('Play season 2, episode 3');
});
