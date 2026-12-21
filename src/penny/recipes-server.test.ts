import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { createPennyRecipes } from '../../lib/penny-recipes.cjs';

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
