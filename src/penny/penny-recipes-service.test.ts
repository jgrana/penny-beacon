import { describe, expect, it } from 'vitest';
import { pennyRecipes } from './RecipesView';
import type { Hass } from './useParentHass';

const fakeHass = (response: unknown, seen: unknown[] = []) => ({
  callWS: async (msg: unknown) => { seen.push(msg); return { response }; },
}) as unknown as Hass;

describe('pennyRecipes (view_assist.penny_recipes)', () => {
  it('calls the service with a response and returns it', async () => {
    const seen: unknown[] = [];
    const res = await pennyRecipes(fakeHass({ added_to_grocery: ['Lemon'] }, seen), { action: 'shop', start: '2026-12-22' });
    expect(res).toEqual({ added_to_grocery: ['Lemon'] });
    expect(seen[0]).toMatchObject({
      type: 'call_service', domain: 'view_assist', service: 'penny_recipes', return_response: true,
      service_data: { action: 'shop', start: '2026-12-22' },
    });
  });

  it('throws the service error text', async () => {
    await expect(pennyRecipes(fakeHass({ error: 'No saved recipe called soup' }), { action: 'read', recipe: 'soup' }))
      .rejects.toThrow('No saved recipe called soup');
  });
});
