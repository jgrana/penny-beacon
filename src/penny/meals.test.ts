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
