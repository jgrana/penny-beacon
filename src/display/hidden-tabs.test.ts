import { describe, expect, it } from 'vitest';
import {
  HIDEABLE_TABS,
  isTabHidden,
  normalizeHiddenTabs,
  splitMobileTabs,
} from './hidden-tabs';

describe('normalizeHiddenTabs', () => {
  it('keeps known ids once, in sidebar order', () => {
    expect(normalizeHiddenTabs(['photos', 'music', 'plex', 'photos', 'nope', 7, 'settings'])).toEqual(['music', 'plex', 'photos']);
  });

  it('treats a missing or broken value as nothing hidden', () => {
    expect(normalizeHiddenTabs(undefined)).toEqual([]);
    expect(normalizeHiddenTabs('music')).toEqual([]);
  });

  it('keeps the dashboard when every tab would be hidden', () => {
    const hidden = normalizeHiddenTabs([...HIDEABLE_TABS]);
    expect(hidden).not.toContain('dashboard');
    expect(hidden).toHaveLength(HIDEABLE_TABS.length - 1);
  });
});

describe('isTabHidden', () => {
  it('never hides settings', () => {
    expect(isTabHidden(['settings'], 'settings')).toBe(false);
    expect(isTabHidden(['music'], 'music')).toBe(true);
    expect(isTabHidden(['music'], 'photos')).toBe(false);
  });
});

describe('splitMobileTabs', () => {
  it('matches the original bar when nothing is hidden', () => {
    const { bar, more } = splitMobileTabs([...HIDEABLE_TABS]);
    expect(bar).toEqual(['dashboard', 'calendar', 'chores', 'music']);
    expect(more).toEqual(['grocery', 'meals', 'recipes', 'pantry', 'notes', 'memory', 'research', 'whatsnew', 'tasks', 'leaderboard', 'plex', 'draw', 'photos', 'timer', 'weather']);
  });

  it('gives a hidden tab\'s slot to the next shown tab', () => {
    const visible = HIDEABLE_TABS.filter((id) => id !== 'music' && id !== 'photos');
    const { bar, more } = splitMobileTabs(visible);
    expect(bar).toEqual(['dashboard', 'calendar', 'chores', 'grocery']);
    expect(more).toEqual(['meals', 'recipes', 'pantry', 'notes', 'memory', 'research', 'whatsnew', 'tasks', 'leaderboard', 'plex', 'draw', 'timer', 'weather']);
  });

  it('leaves More empty when four or fewer tabs are shown', () => {
    expect(splitMobileTabs(['calendar', 'grocery'])).toEqual({ bar: ['calendar', 'grocery'], more: [] });
  });
});
