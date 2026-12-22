import { expect, it } from 'vitest';
import { eveningOf } from './DinnerStrip';
import type { PlanEntry } from './PennyMealsView';

it('clearing an evening takes the dinner and its sides, never breakfast, lunch or another day', () => {
  const e = (id: string, date: string, mealType: string) => ({ id, date, mealType, title: id, recipe: null }) as unknown as PlanEntry;
  const plan = [e('a', '2026-12-22', 'dinner'), e('b', '2026-12-22', 'side'), e('c', '2026-12-22', 'lunch'), e('d', '2026-12-23', 'dinner')];
  expect(eveningOf(plan, '2026-12-22').map((x) => x.id)).toEqual(['a', 'b']);
});
