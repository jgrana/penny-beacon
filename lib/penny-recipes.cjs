'use strict';

/**
 * Penny fork: read-only recipe book from Mealie.
 *
 * GET /api/penny/recipes?search=&tags=a,b&categories=c&page=1&perPage=48&sort=name|newest|rating|recent
 * GET /api/penny/recipes/<slug>
 * GET /api/penny/recipe-organizers           tags and categories, with recipe counts
 * GET /api/penny/recipe-image/<id>/<size>    size: tiny | min | original (webp)
 *
 * Uses the same Mealie URL and token as Beacon's meal plan (MEALIE_URL,
 * MEALIE_TOKEN from the app options). Nothing here writes to Mealie.
 */
const { readMealieConfig, defaultRequest } = require('./mealie.cjs');

const TIMEOUT_MS = 10000;
const MAX_JSON = 4 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const ORGANIZER_CACHE_MS = 10 * 60 * 1000;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,199}$/i;
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const IMAGE_FILES = { tiny: 'tiny-original.webp', min: 'min-original.webp', original: 'original.webp' };
const SORTS = {
  name: ['name', 'asc'],
  newest: ['created_at', 'desc'],
  rating: ['rating', 'desc'],
  recent: ['last_made', 'desc'],
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function slugList(raw) {
  if (!raw) return [];
  return String(raw).split(',').map((s) => s.trim()).filter((s) => SLUG.test(s)).slice(0, 10);
}

function clampInt(raw, min, max, fallback) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const names = (list) => (Array.isArray(list) ? list : [])
  .filter((x) => x && x.name)
  .map((x) => ({ name: String(x.name), slug: String(x.slug || '') }));

function summary(r) {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description || '',
    hasImage: Boolean(r.image),
    rating: r.rating ?? null,
    totalTime: r.totalTime || r.performTime || null,
    prepTime: r.prepTime || null,
    servings: r.recipeServings || null,
    yield: r.recipeYield || null,
    tags: names(r.tags),
    categories: names(r.recipeCategory),
    dateAdded: r.dateAdded || r.createdAt || null,
    lastMade: r.lastMade || null,
  };
}

function detail(r) {
  return {
    ...summary(r),
    performTime: r.performTime || null,
    cookTime: r.cookTime || null,
    orgURL: typeof r.orgURL === 'string' && /^https?:\/\//.test(r.orgURL) ? r.orgURL : null,
    ingredients: (r.recipeIngredient || []).map((i) => ({
      title: i.title || null,
      text: i.display || [i.quantity || '', i.unit && i.unit.name, i.food && i.food.name, i.note].filter(Boolean).join(' ').trim()
        || i.originalText || i.note || '',
    })),
    steps: (r.recipeInstructions || []).map((s) => ({ title: s.title || null, text: s.text || '' })).filter((s) => s.text),
    notes: (r.notes || []).map((n) => ({ title: n.title || '', text: n.text || '' })).filter((n) => n.text || n.title),
    tools: names(r.tools),
  };
}

function createPennyRecipes(options = {}) {
  const env = options.env || process.env;
  const request = options.request || defaultRequest;
  let organizers = null;

  async function get(path, maxBytes = MAX_JSON) {
    const cfg = readMealieConfig(env);
    if (!cfg.configured || !cfg.urlOk) {
      const err = new Error('not_configured');
      err.status = 503;
      throw err;
    }
    const res = await request(`${cfg.base}${path}`, { token: cfg.token, timeoutMs: TIMEOUT_MS, maxBytes });
    if (res.status === 404) {
      const err = new Error('not_found');
      err.status = 404;
      throw err;
    }
    if (res.status < 200 || res.status >= 300) {
      const err = new Error(`mealie_${res.status}`);
      err.status = 502;
      throw err;
    }
    return res;
  }

  async function getJson(path) {
    const res = await get(path);
    return JSON.parse(Buffer.from(res.body).toString('utf8'));
  }

  async function list(query) {
    const page = clampInt(query.get('page'), 1, 1000, 1);
    const perPage = clampInt(query.get('perPage'), 1, 100, 48);
    const [orderBy, orderDirection] = SORTS[query.get('sort')] || SORTS.name;
    const params = new URLSearchParams({ page: String(page), perPage: String(perPage), orderBy, orderDirection });
    const search = String(query.get('search') || '').trim().slice(0, 100);
    if (search) params.set('search', search);
    for (const t of slugList(query.get('tags'))) params.append('tags', t);
    for (const c of slugList(query.get('categories'))) params.append('categories', c);
    if (query.get('tags')) params.set('requireAllTags', 'true');
    if (query.get('categories')) params.set('requireAllCategories', 'true');
    const body = await getJson(`/api/recipes?${params.toString()}`);
    return {
      page: body.page || page,
      totalPages: body.total_pages ?? body.totalPages ?? 1,
      total: body.total ?? (body.items || []).length,
      items: (body.items || []).map(summary),
    };
  }

  async function organizerList() {
    if (organizers && Date.now() - organizers.at < ORGANIZER_CACHE_MS) return organizers.data;
    const [tags, categories] = await Promise.all([
      getJson('/api/organizers/tags?perPage=-1&orderBy=name&orderDirection=asc'),
      getJson('/api/organizers/categories?perPage=-1&orderBy=name&orderDirection=asc'),
    ]);
    const data = { tags: names(tags.items || tags), categories: names(categories.items || categories) };
    organizers = { at: Date.now(), data };
    return data;
  }

  async function handle(req, res, pathname, query) {
    if (req.method !== 'GET') {
      send(res, 405, { error: 'method_not_allowed' });
      return;
    }
    try {
      if (pathname === '/api/penny/recipes') {
        send(res, 200, await list(query));
        return;
      }
      if (pathname === '/api/penny/recipe-organizers') {
        send(res, 200, await organizerList());
        return;
      }
      const one = pathname.match(/^\/api\/penny\/recipes\/([^/]+)$/);
      if (one) {
        const slug = decodeURIComponent(one[1]);
        if (!SLUG.test(slug)) { send(res, 400, { error: 'bad_slug' }); return; }
        send(res, 200, detail(await getJson(`/api/recipes/${encodeURIComponent(slug)}`)));
        return;
      }
      const img = pathname.match(/^\/api\/penny\/recipe-image\/([^/]+)\/(tiny|min|original)$/);
      if (img) {
        if (!UUID.test(img[1])) { send(res, 400, { error: 'bad_id' }); return; }
        const r = await get(`/api/media/recipes/${img[1]}/images/${IMAGE_FILES[img[2]]}`, MAX_IMAGE);
        res.writeHead(200, {
          'Content-Type': String(r.headers['content-type'] || 'image/webp'),
          'Cache-Control': 'private, max-age=86400',
        });
        res.end(Buffer.from(r.body));
        return;
      }
      send(res, 404, { error: 'not_found' });
    } catch (err) {
      const status = err && err.status ? err.status : 502;
      if (status >= 500) console.warn(`[penny] recipes: ${err && err.message}`);
      send(res, status, { error: err && err.message ? err.message : 'mealie_unavailable' });
    }
  }

  return { handle, list, organizerList };
}

module.exports = { createPennyRecipes, summary, detail };
