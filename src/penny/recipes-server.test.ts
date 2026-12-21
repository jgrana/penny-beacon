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
