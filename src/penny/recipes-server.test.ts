import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { createPennyRecipes, dayOf, planStats } from '../../lib/penny-recipes.cjs';
import { madeLine, whenMade, whenPlanned } from './RecipesView';

const env = { MEALIE_URL: 'http://mealie:9000', MEALIE_TOKEN: 'secret-token-123' };

function fakeRes() {
  const r: { status?: number; headers?: Record<string, string>; body?: string; writeHead: (s: number, h: Record<string, string>) => void; end: (b: string) => void } = {
    writeHead(s, h) { r.status = s; r.headers = h; },
    end(b) { r.body = b; },
  };
  return r;
}

describe('penny recipes server', () => {
  it('passes search, tags and sort to Mealie and maps the list', async () => {
    const urls: string[] = [];
    const svc = createPennyRecipes({
      env,
      request: async (url: string) => {
        urls.push(url);
        return { status: 200, headers: {}, body: Buffer.from(JSON.stringify({
          page: 1, total_pages: 1, total: 1,
          items: [{ id: 'a1', slug: 'tacos', name: 'Tacos', image: 'x', tags: [{ name: 'Quick', slug: 'quick' }], recipeCategory: [] }],
        })) };
      },
    });
    const res = fakeRes();
    await svc.handle({ method: 'GET' } as never, res as never, '/api/penny/recipes',
      new URLSearchParams('search=taco&tags=quick,bad slug!&sort=newest'));
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body as string);
    expect(body.items[0]).toMatchObject({ slug: 'tacos', hasImage: true, tags: [{ name: 'Quick', slug: 'quick' }] });
    expect(urls[0]).toContain('search=taco');
    expect(urls[0]).toContain('tags=quick');
    expect(urls[0]).not.toContain('bad');
    expect(urls[0]).toContain('orderBy=created_at');
  });

  it('refuses bad image ids and reports a missing setup', async () => {
    const svc = createPennyRecipes({ env, request: async () => ({ status: 200, headers: {}, body: Buffer.from('') }) });
    const res = fakeRes();
    await svc.handle({ method: 'GET' } as never, res as never, '/api/penny/recipe-image/../../etc/min', new URLSearchParams());
    expect(res.status).toBe(404);
    const off = createPennyRecipes({ env: {} });
    const res2 = fakeRes();
    await off.handle({ method: 'GET' } as never, res2 as never, '/api/penny/recipes', new URLSearchParams());
    expect(res2.status).toBe(503);
  });
});

describe('penny meal plan server', () => {
  it('adds a recipe to the plan, clears the shared cache, and rejects bad input', async () => {
    const writes: { url: string; method: string; body: unknown }[] = [];
    const cache = new Map([['x', 1]]);
    const svc = createPennyRecipes({
      env,
      mealieCache: cache,
      write: async (url: string, method: string, _t: string, body: unknown) => {
        writes.push({ url, method, body });
        return { status: 201, body: Buffer.from(JSON.stringify({ id: 7, date: '2026-12-22', entryType: 'dinner', recipe: { id: 'r', slug: 's', name: 'Tacos', image: 'i' } })) };
      },
    });
    const entry = await svc.planAdd({ date: '2026-12-22', mealType: 'dinner', recipeId: '0b7d3f9e-1111-2222-3333-444455556666' });
    expect(entry).toMatchObject({ id: 7, title: 'Tacos', recipe: { slug: 's', hasImage: true } });
    expect(writes[0]).toMatchObject({ method: 'POST', url: 'http://mealie:9000/api/households/mealplans' });
    expect(cache.size).toBe(0);
    await expect(svc.planAdd({ date: 'tomorrow', mealType: 'dinner', title: 'x' })).rejects.toThrow('bad_entry');
    await expect(svc.planAdd({ date: '2026-12-22', mealType: 'brunch', title: 'x' })).rejects.toThrow('bad_entry');
    await svc.planRemove('7');
    expect(writes[1]).toMatchObject({ method: 'DELETE', url: 'http://mealie:9000/api/households/mealplans/7' });
    await expect(svc.planRemove('../x')).rejects.toThrow('bad_id');
  });
});

describe('times made, from the meal plan', () => {
  it('counts different days up to today and finds the next planned day', () => {
    const stats = planStats([
      { recipeId: 'a', date: '2026-12-10' },
      { recipeId: 'a', date: '2026-12-10' }, // lunch and dinner the same day: once
      { recipe: { id: 'a' }, date: '2026-12-14' },
      { recipeId: 'a', date: '2026-12-28' },
      { recipeId: 'a', date: '2026-12-24' },
      { recipeId: 'b', date: '2026-12-22' },
      { title: 'Leftovers', date: '2026-12-12' },
    ], '2026-12-21');
    expect(stats.a).toEqual({ count: 2, last: '2026-12-14', next: '2026-12-24' });
    expect(stats.b).toEqual({ count: 0, last: null, next: '2026-12-22' });
  });

  it('adds counts to the list, sorts recently made itself, and refreshes after a plan change', async () => {
    let plan = [{ recipeId: 'a1', date: '2026-12-10' }];
    const urls: string[] = [];
    const svc = createPennyRecipes({
      env: { ...env, TZ: 'America/New_York' },
      request: async (url: string) => {
        urls.push(url);
        if (url.includes('/mealplans')) return { status: 200, headers: {}, body: Buffer.from(JSON.stringify({ items: plan })) };
        return { status: 200, headers: {}, body: Buffer.from(JSON.stringify({
          page: 1, total_pages: 1, total: 2,
          items: [{ id: 'a1', slug: 'tacos', name: 'Tacos' }, { id: 'b2', slug: 'soup', name: 'Soup' }],
        })) };
      },
      write: async () => ({ status: 200, body: Buffer.from('{}') }),
    });
    const res = fakeRes();
    await svc.handle({ method: 'GET' } as never, res as never, '/api/penny/recipes', new URLSearchParams('sort=recent'));
    const items = JSON.parse(res.body as string).items;
    expect(items.map((x: { slug: string }) => x.slug)).toEqual(['tacos', 'soup']);
    expect(items[0]).toMatchObject({ timesMade: 1, lastMade: '2026-12-10' });
    expect(items[1]).toMatchObject({ timesMade: 0, lastMade: null });
    expect(urls.find((u) => u.includes('/api/recipes?'))).toContain('perPage=-1');
    const planUrl = new URL(urls.find((u) => u.includes('/mealplans')) as string);
    expect(planUrl.searchParams.get('start_date')).toBe('2000-01-01');
    expect(planUrl.searchParams.get('end_date')).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    plan = [...plan, { recipeId: 'b2', date: '2026-12-11' }];
    await svc.planAdd({ date: '2026-12-11', mealType: 'dinner', recipeId: '00000000-0000-0000-0000-000000000000' });
    const res2 = fakeRes();
    await svc.handle({ method: 'GET' } as never, res2 as never, '/api/penny/recipes', new URLSearchParams('sort=recent'));
    expect(JSON.parse(res2.body as string).items[0]).toMatchObject({ slug: 'soup', timesMade: 1 });
  });

  it('writes days as YYYY-MM-DD even where the locale formats them differently', () => {
    const ts = Date.UTC(2026, 11, 22, 3); // 10 PM on Dec 21 in New York
    expect(dayOf(ts, 'America/New_York')).toBe('2026-12-21');
    expect(dayOf(ts, 'UTC')).toBe('2026-12-22');
    expect(dayOf(ts, 'Not/AZone')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dayOf(ts, undefined)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dayOf(NaN, 'UTC')).toBeNull();
    // The app image's Node formats en-CA dates as 12/21/2026; that must not leak out.
    const real = Date.prototype.toLocaleDateString;
    Date.prototype.toLocaleDateString = function () { return '12/21/2026'; };
    try {
      expect(dayOf(ts, 'America/New_York')).toBe('2026-12-21');
      expect(dayOf(ts, undefined)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    } finally {
      Date.prototype.toLocaleDateString = real;
    }
  });

  it('words the made line', () => {
    const now = new Date(2026, 11, 21, 18);
    expect(whenMade('2026-12-21', now)).toBe('today');
    expect(whenMade('2026-12-20', now)).toBe('yesterday');
    expect(whenMade('2026-12-16', now)).toBe('5 days ago');
    expect(whenMade('2026-11-02', now)).toBe('Nov 2');
    expect(whenPlanned('2026-12-22', now)).toBe('tomorrow');
    expect(whenPlanned('2026-12-21', now)).toBeNull();
    expect(madeLine(0, null)).toBe('Not made yet');
    expect(madeLine(3, null)).toBe('Made 3 times');
  });
});
