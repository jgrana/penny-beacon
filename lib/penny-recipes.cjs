'use strict';

/**
 * Penny fork: read-only recipe book from Mealie.
 *
 * GET /api/penny/recipes?search=&tags=a,b&categories=c&page=1&perPage=48&sort=name|newest|rating|recent
 * GET /api/penny/recipes/<slug>
 * GET /api/penny/recipe-organizers           tags and categories, with recipe counts
 * GET /api/penny/recipe-image/<id>/<size>    size: tiny | min | original (webp)
 * GET    /api/penny/meal-plan?start=YYYY-MM-DD&end=YYYY-MM-DD
 * POST   /api/penny/meal-plan   {date, mealType, recipeId?, title?}
 * DELETE /api/penny/meal-plan/<id>
 *
 * Uses the same Mealie URL and token as Beacon's meal plan (MEALIE_URL,
 * MEALIE_TOKEN from the app options). The only writes are meal plan entries.
 *
 * Times made and last made come from the meal plan (the one the Meals screen and
 * Penny use): each different day up to today a recipe was planned counts once.
 * nextPlanned is its next day on the plan after today.
 */
const http = require('http');
const https = require('https');
const { readMealieConfig, defaultRequest } = require('./mealie.cjs');

const TIMEOUT_MS = 10000;
const MAX_JSON = 4 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const ORGANIZER_CACHE_MS = 10 * 60 * 1000;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,199}$/i;
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const IMAGE_FILES = { tiny: 'tiny-original.webp', min: 'min-original.webp', original: 'original.webp' };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MEAL_TYPES = new Set(['breakfast', 'lunch', 'dinner', 'side', 'snack', 'drink', 'dessert']);
const MADE_CACHE_MS = 60 * 1000;
const PLAN_AHEAD_DAYS = 60;

/**
 * Calendar day (YYYY-MM-DD) in the home's time zone (TZ from Home Assistant).
 * Built from parts, not toLocaleDateString('en-CA'): Node builds without full ICU
 * (as in the app image) format that as 12/21/2026, which Mealie rejects.
 */
function dayOf(ts, timeZone) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  if (timeZone) {
    try {
      const parts = {};
      for (const p of new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d)) parts[p.type] = p.value;
      const day = `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
      if (DAY.test(day)) return day;
    } catch {
      // Unknown time zone or no ICU data: fall through to the process's local day.
    }
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** {recipeId: {count, last, next}} from meal plan entries, relative to today. */
function planStats(entries, today) {
  const days = new Map();
  const next = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    const id = e && (e.recipeId || (e.recipe && e.recipe.id));
    const date = e && String(e.date || '').slice(0, 10);
    if (!id || !DAY.test(date)) continue;
    if (date <= today) {
      if (!days.has(id)) days.set(id, new Set());
      days.get(id).add(date);
    } else if (!next.has(id) || date < next.get(id)) {
      next.set(id, date);
    }
  }
  const out = {};
  for (const id of new Set([...days.keys(), ...next.keys()])) {
    const set = days.get(id) || new Set();
    out[id] = { count: set.size, last: set.size ? [...set].sort().pop() : null, next: next.get(id) || null };
  }
  return out;
}

/** JSON POST or DELETE to Mealie. */
function sendJson(targetUrl, method, token, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(targetUrl);
    const lib = url.protocol === 'https:' ? https : http;
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = lib.request(url, {
      method,
      timeout: TIMEOUT_MS,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
      },
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size <= MAX_JSON) chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', () => reject(new Error('network')));
    if (payload) req.write(payload);
    req.end();
  });
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too_large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('bad_json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function planEntry(e) {
  const r = e.recipe || null;
  return {
    id: e.id,
    date: e.date,
    mealType: e.entryType || 'dinner',
    title: e.title || (r && r.name) || '',
    text: e.text || '',
    recipe: r ? { id: r.id, slug: r.slug, name: r.name, hasImage: Boolean(r.image) } : null,
  };
}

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

function summary(r, made) {
  const m = (made && made[r.id]) || null;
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
    lastMade: (m && m.last) || null,
    timesMade: m ? m.count : 0,
    nextPlanned: (m && m.next) || null,
  };
}

function detail(r, made) {
  return {
    ...summary(r, made),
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
  const write = options.write || sendJson;
  /** Beacon's own Mealie meal plan cache, cleared after a write so its view catches up. */
  const sharedCache = options.mealieCache || null;
  let organizers = null;
  let planScope = 'households';
  let madeCache = null;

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

  /** Times made per recipe from the meal plan. Never fails the page: no stats is better than no recipes. */
  async function made() {
    if (madeCache && Date.now() - madeCache.at < MADE_CACHE_MS) return madeCache.data;
    const today = dayOf(Date.now(), env.TZ);
    const end = dayOf(Date.now() + PLAN_AHEAD_DAYS * 86400000, env.TZ);
    let data = {};
    try {
      data = planStats((await planFetch('2000-01-01', end)).items || [], today);
    } catch (err) {
      if (err && err.status === 503) throw err;
      console.warn(`[penny] recipes: meal plan ${err && err.message}`);
    }
    madeCache = { at: Date.now(), data };
    return data;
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
    if (query.get('sort') === 'recent') {
      // Last made comes from the meal plan, which Mealie can't sort by: sort here.
      params.set('page', '1');
      params.set('perPage', '-1');
      params.set('orderBy', 'name');
      params.set('orderDirection', 'asc');
      const [all, stats] = await Promise.all([getJson(`/api/recipes?${params.toString()}`), made()]);
      const items = (all.items || []).map((r) => summary(r, stats))
        .sort((x, y) => String(y.lastMade || '').localeCompare(String(x.lastMade || '')));
      return {
        page,
        totalPages: Math.max(1, Math.ceil(items.length / perPage)),
        total: items.length,
        items: items.slice((page - 1) * perPage, page * perPage),
      };
    }
    const [body, stats] = await Promise.all([getJson(`/api/recipes?${params.toString()}`), made()]);
    return {
      page: body.page || page,
      totalPages: body.total_pages ?? body.totalPages ?? 1,
      total: body.total ?? (body.items || []).length,
      items: (body.items || []).map((r) => summary(r, stats)),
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

  function config() {
    const cfg = readMealieConfig(env);
    if (!cfg.configured || !cfg.urlOk) throw Object.assign(new Error('not_configured'), { status: 503 });
    return cfg;
  }

  async function planFetch(start, end, perPage = '-1') {
    const params = new URLSearchParams({ start_date: start, end_date: end, page: '1', perPage, orderBy: 'date', orderDirection: 'asc' });
    try {
      return await getJson(`/api/${planScope}/mealplans?${params.toString()}`);
    } catch (err) {
      if (err.status !== 404 || planScope === 'groups') throw err;
      planScope = 'groups'; // Mealie before v2
      return getJson(`/api/${planScope}/mealplans?${params.toString()}`);
    }
  }

  async function planList(start, end) {
    if (!DAY.test(start || '') || !DAY.test(end || '')) throw Object.assign(new Error('bad_range'), { status: 400 });
    const body = await planFetch(start, end, '200');
    return { entries: (body.items || []).map(planEntry) };
  }

  async function planAdd(input) {
    const cfg = config();
    const date = String(input.date || '');
    const mealType = String(input.mealType || 'dinner');
    const recipeId = input.recipeId ? String(input.recipeId) : null;
    const title = String(input.title || '').trim().slice(0, 120);
    if (!DAY.test(date) || !MEAL_TYPES.has(mealType)) throw Object.assign(new Error('bad_entry'), { status: 400 });
    if (recipeId && !UUID.test(recipeId)) throw Object.assign(new Error('bad_recipe'), { status: 400 });
    if (!recipeId && !title) throw Object.assign(new Error('bad_entry'), { status: 400 });
    const res = await write(`${cfg.base}/api/${planScope}/mealplans`, 'POST', cfg.token, {
      date, entryType: mealType, title: recipeId ? '' : title, text: '', recipeId,
    });
    if (res.status < 200 || res.status >= 300) throw Object.assign(new Error(`mealie_${res.status}`), { status: 502 });
    if (sharedCache) sharedCache.clear();
    madeCache = null;
    try { return planEntry(JSON.parse(res.body.toString('utf8'))); } catch { return { ok: true }; }
  }

  async function planRemove(id) {
    const cfg = config();
    if (!/^\d{1,12}$/.test(id) && !UUID.test(id)) throw Object.assign(new Error('bad_id'), { status: 400 });
    const res = await write(`${cfg.base}/api/${planScope}/mealplans/${id}`, 'DELETE', cfg.token);
    if (res.status === 404) throw Object.assign(new Error('not_found'), { status: 404 });
    if (res.status < 200 || res.status >= 300) throw Object.assign(new Error(`mealie_${res.status}`), { status: 502 });
    if (sharedCache) sharedCache.clear();
    madeCache = null;
    return { ok: true };
  }

  async function handle(req, res, pathname, query) {
    try {
      if (pathname === '/api/penny/meal-plan' && req.method === 'POST') {
        send(res, 200, await planAdd(await readBody(req)));
        return;
      }
      const del = pathname.match(/^\/api\/penny\/meal-plan\/([^/]+)$/);
      if (del && req.method === 'DELETE') {
        send(res, 200, await planRemove(decodeURIComponent(del[1])));
        return;
      }
      if (req.method !== 'GET') {
        send(res, 405, { error: 'method_not_allowed' });
        return;
      }
      if (pathname === '/api/penny/meal-plan') {
        send(res, 200, await planList(query.get('start'), query.get('end')));
        return;
      }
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
        const [recipe, stats] = await Promise.all([getJson(`/api/recipes/${encodeURIComponent(slug)}`), made()]);
        send(res, 200, detail(recipe, stats));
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

  return { handle, list, organizerList, planList, planAdd, planRemove };
}

module.exports = { createPennyRecipes, summary, detail, planStats, dayOf };
