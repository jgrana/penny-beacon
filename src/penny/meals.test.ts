import { describe, expect, it } from 'vitest';
import { suggestMeals } from './PennyMealsView';
import type { RecipeSummary } from './RecipesView';

const r = (id: string, extra: Partial<RecipeSummary> = {}): RecipeSummary => ({
  id, slug: id, name: id, description: '', hasImage: true, rating: null, totalTime: null, prepTime: null,
  servings: null, yield: null, tags: [], categories: [], dateAdded: null, lastMade: null, ...extra,
});

describe('meal suggestions', () => {
  const today = new Date(2026, 11, 21);
  it('skips planned and recently made recipes and puts rated ones first', () => {
    const all = [r('a'), r('b', { rating: 5 }), r('c', { lastMade: '2026-12-18' }), r('d'), r('e', { lastMade: '2026-11-01', rating: 4 })];
    const out = suggestMeals(all, new Set(['d']), 'dinner', today, 6).map((x) => x.id);
    expect(out).not.toContain('c');
    expect(out).not.toContain('d');
    expect(out.slice(0, 2)).toEqual(['b', 'e']);
    expect(out).toContain('a');
  });
  it('prefers breakfast-tagged recipes for breakfast when there are enough', () => {
    const tag = [{ name: 'Breakfast', slug: 'breakfast' }];
    const all = [r('x'), r('p', { tags: tag }), r('q', { tags: tag }), r('y')];
    expect(suggestMeals(all, new Set(), 'breakfast', today).map((x) => x.id).sort()).toEqual(['p', 'q']);
  });
});

import { dinnerDays } from './DinnerStrip';
describe('dinnerDays', () => {
  const e = (id: number, date: string, mealType: string, title: string) => ({ id, date, mealType, title, text: '', recipe: null });
  it('starts tonight, puts the dinner before its sides and ignores other meals', () => {
    const d = dinnerDays([
      e(1, '2026-12-21', 'side', 'Salad'), e(2, '2026-12-21', 'dinner', 'Tacos'), e(3, '2026-12-22', 'lunch', 'Soup'),
    ], new Date(2026, 11, 21, 18));
    expect(d).toHaveLength(7);
    expect([d[0].label, d[0].main?.title, d[0].more]).toEqual(['Tonight', 'Tacos', 1]);
    expect([d[1].label, d[1].main]).toEqual(['Tue', null]);
    expect(d[6].key).toBe('2026-12-27');
  });
});
