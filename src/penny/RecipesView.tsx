/**
 * Penny fork: the family recipe book (Mealie), as a Beacon screen.
 * Search, category and tag filters, sort, photo grid, and a recipe sheet with
 * ingredients to tick, steps, notes, "add to grocery" and "plan it".
 * Data comes from Beacon's server (lib/penny-recipes.cjs), which holds the
 * Mealie token; grocery and meal plan writes go through Home Assistant.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CalendarPlus, Check, ChefHat, Clock, ExternalLink, History, Search, ShoppingCart, Star, Users, X, Pencil, Plus, Trash2,
} from 'lucide-react';
import { getIngressBasePath, isAddOn } from '../utils/ha-env';
import { withDeviceSession } from '../api/device-session';
import { usePennyOpen, type Hass } from './useParentHass';
import './recipes.css';

interface Organizer { name: string; slug: string }
export interface RecipeSummary {
  id: string; slug: string; name: string; description: string; hasImage: boolean; rating: number | null;
  totalTime: string | null; prepTime: string | null; servings: number | null; yield: string | null;
  tags: Organizer[]; categories: Organizer[]; dateAdded: string | null; lastMade: string | null;
  /** Different days up to today it was on the meal plan. lastMade is the latest of those (YYYY-MM-DD). */
  timesMade?: number;
  /** Its next day on the meal plan after today (YYYY-MM-DD). */
  nextPlanned?: string | null;
}
interface RecipeDetail extends RecipeSummary {
  performTime: string | null; cookTime: string | null; orgURL: string | null;
  ingredients: { title: string | null; text: string }[];
  steps: { title: string | null; text: string }[];
  notes: { title: string; text: string }[];
  tools: Organizer[];
}

const SORTS = [
  { id: 'name', label: 'A to Z' },
  { id: 'newest', label: 'Newest' },
  { id: 'recent', label: 'Recently made' },
  { id: 'rating', label: 'Top rated' },
];
const PAGE = 36;
const GROCERY_LIST = 'todo.shopping_list';

export function apiBase(): string {
  try {
    return isAddOn() ? getIngressBasePath().replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}
export const recipeImage = (id: string, size: 'tiny' | 'min' | 'original') =>
  withDeviceSession(`${apiBase()}/api/penny/recipe-image/${encodeURIComponent(id)}/${size}`);

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, { cache: 'no-store', signal });
  if (!res.ok) {
    let code = `http_${res.status}`;
    try { code = (await res.json()).error || code; } catch { /* not json */ }
    throw new Error(code);
  }
  return res.json() as Promise<T>;
}

/** Mealie times are free text ("1 hour 10 minutes", "PT30M", "30"). Keep it short. */
export function shortTime(t: string | null): string | null {
  if (!t) return null;
  const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?$/i.exec(t.trim());
  if (iso) {
    const h = Number(iso[1] || 0); const m = Number(iso[2] || 0);
    return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  }
  if (/^\d+$/.test(t.trim())) return `${t.trim()} min`;
  return t.replace(/hours?/i, 'h').replace(/minutes?|mins?/i, 'min').trim();
}

/** "today", "yesterday", "5 days ago", else "Dec 14" (with the year when it is not this year). */
/** A meal plan day (YYYY-MM-DD) is a local date; anything else is a timestamp. */
function parseDay(v: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
}

export function whenMade(iso: string | null | undefined, now = new Date()): string | null {
  if (!iso) return null;
  const d = parseDay(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(now) - day(d)) / 86400000);
  if (ago <= 0) return 'today';
  if (ago === 1) return 'yesterday';
  if (ago < 14) return `${ago} days ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** "tomorrow", "Friday" (within a week), else "Jan 4". */
export function whenPlanned(day: string | null | undefined, now = new Date()): string | null {
  if (!day) return null;
  const d = parseDay(day);
  if (Number.isNaN(d.getTime())) return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const ahead = Math.round((d.getTime() - start) / 86400000);
  if (ahead <= 0) return null;
  if (ahead === 1) return 'tomorrow';
  if (ahead < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "Made 3 times · last 5 days ago", "Not made yet · planned tomorrow", or "Not made yet". From the meal plan. */
export function madeLine(times: number | undefined, last: string | null | undefined, next?: string | null): string {
  const when = whenMade(last);
  const n = times || (when ? 1 : 0);
  const made = n ? `Made ${n === 1 ? 'once' : `${n} times`}${when ? ` · last ${when}` : ''}` : 'Not made yet';
  const planned = whenPlanned(next);
  return planned ? `${made} · planned ${planned}` : made;
}

export function RecipesView({ hass, openSlug, onOpened, onReading }: {
  hass: Hass | null; openSlug?: string | null; onOpened?: () => void;
  /** Told while a recipe is open, so the screen saver doesn't cover it in the middle of cooking. */
  onReading?: (reading: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name');
  const [cats, setCats] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [organizers, setOrganizers] = useState<{ tags: Organizer[]; categories: Organizer[] } | null>(null);
  const [items, setItems] = useState<RecipeSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<RecipeSummary | null>(null);
  const reading = open !== null;
  useEffect(() => {
    if (!reading || !onReading) return;
    onReading(true);
    return () => onReading(false);
  }, [reading, onReading]);
  const [showAllTags, setShowAllTags] = useState(false);

  // Opened by Penny ("show me the cashew chicken"): go straight to that recipe.
  useEffect(() => {
    if (!openSlug) return;
    setOpen({ id: '', slug: openSlug, name: '', description: '', hasImage: false, rating: null, totalTime: null, prepTime: null,
      servings: null, yield: null, tags: [], categories: [], dateAdded: null, lastMade: null, timesMade: 0, nextPlanned: null });
    onOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSlug]);

  // Debounce typing.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    getJson<{ tags: Organizer[]; categories: Organizer[] }>('/api/penny/recipe-organizers')
      .then(setOrganizers)
      .catch(() => setOrganizers({ tags: [], categories: [] }));
  }, []);

  const load = useCallback(async (p: number, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(p), perPage: String(PAGE), sort });
    if (query) params.set('search', query);
    if (cats.length) params.set('categories', cats.join(','));
    if (tags.length) params.set('tags', tags.join(','));
    try {
      const body = await getJson<{ items: RecipeSummary[]; total: number; page: number; totalPages: number }>(
        `/api/penny/recipes?${params.toString()}`, signal,
      );
      setItems((prev) => (p === 1 ? body.items : [...prev, ...body.items]));
      setTotal(body.total);
      setPage(body.page);
      setTotalPages(body.totalPages);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [query, sort, cats, tags]);

  useEffect(() => {
    const ctl = new AbortController();
    load(1, ctl.signal);
    return () => ctl.abort();
  }, [load]);

  // Load the next page when the end of the grid scrolls into view.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !loading && page < totalPages) load(page + 1);
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [load, loading, page, totalPages]);

  const toggle = (list: string[], set: (v: string[]) => void, slug: string) =>
    set(list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug]);

  const shownTags = useMemo(() => {
    const all = organizers?.tags || [];
    if (showAllTags) return all;
    const picked = all.filter((t) => tags.includes(t.slug));
    return [...picked, ...all.filter((t) => !tags.includes(t.slug)).slice(0, Math.max(0, 14 - picked.length))];
  }, [organizers, showAllTags, tags]);

  const filtered = Boolean(query || cats.length || tags.length);

  return (
    <div className="rc-view">
      <header className="rc-head">
        <div className="rc-title">
          <h1>Recipes</h1>
          <span>{loading && !items.length ? 'Loading…' : `${total} ${total === 1 ? 'recipe' : 'recipes'}${filtered ? ' found' : ''}`}</span>
        </div>
        <label className="rc-search">
          <Search size={24} />
          <input
            type="search"
            placeholder="Search recipes or ingredients"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            enterKeyHint="search"
          />
          {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search"><X size={22} /></button>}
        </label>
      </header>

      <div className="rc-filters">
        <div className="rc-chiprow">
          {SORTS.map((s) => (
            <button key={s.id} type="button" className={`rc-chip ${sort === s.id ? 'on' : ''}`} onClick={() => setSort(s.id)}>{s.label}</button>
          ))}
          {filtered && (
            <button type="button" className="rc-chip clear" onClick={() => { setSearch(''); setCats([]); setTags([]); }}>
              <X size={18} />Clear filters
            </button>
          )}
        </div>
        {!!organizers?.categories.length && (
          <div className="rc-chiprow scroll">
            <span className="rc-label">Category</span>
            {organizers.categories.map((c) => (
              <button key={c.slug} type="button" className={`rc-chip cat ${cats.includes(c.slug) ? 'on' : ''}`} onClick={() => toggle(cats, setCats, c.slug)}>
                {c.name}
              </button>
            ))}
          </div>
        )}
        {!!organizers?.tags.length && (
          <div className={`rc-chiprow ${showAllTags ? 'wrap' : 'scroll'}`}>
            <span className="rc-label">Tags</span>
            {shownTags.map((t) => (
              <button key={t.slug} type="button" className={`rc-chip tag ${tags.includes(t.slug) ? 'on' : ''}`} onClick={() => toggle(tags, setTags, t.slug)}>
                {t.name}
              </button>
            ))}
            {organizers.tags.length > 14 && (
              <button type="button" className="rc-chip more" onClick={() => setShowAllTags((v) => !v)}>
                {showAllTags ? 'Fewer' : `All ${organizers.tags.length} tags`}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="rc-scroll">
        {error && (
          <div className="rc-empty">
            {error === 'not_configured'
              ? 'Mealie is not set up in this app yet (add the Mealie URL and token in the app options).'
              : 'Couldn’t reach the recipe book. It will try again when you change a filter.'}
          </div>
        )}
        {!error && !loading && !items.length && (
          <div className="rc-empty"><ChefHat size={48} /><div>No recipes match.</div></div>
        )}
        <div className="rc-grid">
          {items.map((r) => (
            <button key={r.id} type="button" className="rc-card" onClick={() => setOpen(r)}>
              <div className="rc-img">
                {r.hasImage ? <img src={recipeImage(r.id, 'min')} alt="" loading="lazy" /> : <ChefHat size={48} />}
                {r.rating ? <span className="rc-rating"><Star size={16} fill="currentColor" />{r.rating}</span> : null}
              </div>
              <div className="rc-meta">
                <b>{r.name}</b>
                <span>
                  {[shortTime(r.totalTime), r.categories[0]?.name].filter(Boolean).join(' · ') || r.tags.slice(0, 2).map((t) => t.name).join(' · ')}
                </span>
                <span className={`rc-made ${r.timesMade || r.lastMade || r.nextPlanned ? '' : 'never'}`}>
                  <History size={16} /><span>{madeLine(r.timesMade, r.lastMade, r.nextPlanned)}</span>
                </span>
              </div>
            </button>
          ))}
        </div>
        <div ref={sentinel} className="rc-sentinel">{loading && items.length > 0 ? 'Loading more…' : ''}</div>
      </div>

      {open && <RecipeSheet summary={open} hass={hass} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ recipe sheet */
export async function postJson<T>(path: string, method: 'POST' | 'DELETE', body?: unknown): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`http_${res.status}`);
  return res.json() as Promise<T>;
}

/**
 * Penny fork: view_assist.penny_recipes (penny-view-assist) checks ingredients against the pantry
 * (Grocy) and writes the family's notes to Mealie. Throws its error text, so callers can show it.
 */
export async function pennyRecipes<T = Record<string, unknown>>(hass: Hass, data: Record<string, unknown>): Promise<T> {
  const res = await hass.callWS<{ response: T & { error?: string } }>({
    type: 'call_service', domain: 'view_assist', service: 'penny_recipes', service_data: data, return_response: true,
  });
  const r = res.response;
  if (r && typeof r === 'object' && 'error' in r && r.error) throw new Error(String(r.error));
  return r;
}

interface PantryLine { text: string; item?: string; amount?: string; status?: 'have' | 'buy' | 'on_list'; staple?: string | null; in_stock?: string }

export const dayKeyOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function RecipeSheet({ summary, hass, onClose, actions, planFor }: {
  summary: Pick<RecipeSummary, 'id' | 'slug' | 'name'> & Partial<RecipeSummary>;
  hass: Hass | null;
  onClose: () => void;
  /** Extra buttons (the meal plan uses this for Remove and Swap). */
  actions?: ReactNode;
  /** Hide the Plan for dinner button when the recipe is already planned. */
  planFor?: false;
}) {
  const [r, setR] = useState<RecipeDetail | null>(null);
  const [error, setError] = useState(false);
  const [have, setHave] = useState<Set<number>>(new Set());
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  // Penny fork: each ingredient checked against the pantry, by its text.
  const [pantry, setPantry] = useState<Map<string, PantryLine>>(new Map());
  const [editing, setEditing] = useState<{ index: number | null; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    getJson<RecipeDetail>(`/api/penny/recipes/${encodeURIComponent(summary.slug)}`, ctl.signal)
      .then(setR)
      .catch((e) => { if (e.name !== 'AbortError') setError(true); });
    return () => ctl.abort();
  }, [summary.slug, reload]);

  // Pantry check (needs Home Assistant and penny-view-assist; without them the sheet works as before).
  useEffect(() => {
    if (!hass || !r) return;
    let gone = false;
    pennyRecipes<{ ingredients: PantryLine[] }>(hass, { action: 'read', recipe: summary.slug })
      .then((res) => {
        if (gone) return;
        const map = new Map<string, PantryLine>();
        for (const line of res.ingredients || []) if (line.text) map.set(line.text.trim(), line);
        setPantry(map);
        // Tick what the pantry has (or Grocery already lists), so "Add to Grocery" leaves it off.
        setHave((cur) => {
          const next = new Set(cur);
          r.ingredients.forEach((ing, i) => {
            const st = map.get(ing.text.trim())?.status;
            if (st === 'have' || st === 'on_list') next.add(i);
          });
          return next;
        });
      })
      .catch(() => { /* no pantry check */ });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hass, r, summary.slug]);

  // Penny changed a note by voice: show it now.
  usePennyOpen(hass, ({ view, recipe }) => {
    if (view === 'refresh_recipe' && (!recipe || recipe === summary.slug)) setReload((n) => n + 1);
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const say = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(null), 3500); };
  const flip = (set: Set<number>, i: number) => { const n = new Set(set); if (n.has(i)) n.delete(i); else n.add(i); return n; };

  const addToGrocery = async () => {
    if (!hass || !r) return;
    const missing = r.ingredients.map((x, i) => ({ ...x, i })).filter((x) => x.text && !have.has(x.i));
    const skipped = r.ingredients.filter((x, i) => x.text && have.has(i) && pantry.get(x.text.trim())?.status === 'have').length;
    if (!missing.length) { say('Nothing to add: everything is ticked as on hand.'); return; }
    try {
      for (const x of missing) {
        // Penny fork: the grocery name ("Olive oil") with the amount and recipe as its description.
        const p = pantry.get(x.text.trim());
        const item = p?.item ? p.item.charAt(0).toUpperCase() + p.item.slice(1) : x.text;
        const description = [p?.item && p.amount ? p.amount : '', `For ${r.name}`].filter(Boolean).join(' · ');
        await hass.callService('todo', 'add_item', { item, description }, { entity_id: GROCERY_LIST });
      }
      say(`Added ${missing.length} item${missing.length === 1 ? '' : 's'} to Grocery${skipped ? `, left off ${skipped} we have` : ''}.`);
    } catch {
      say('Couldn’t add to Grocery.');
    }
  };

  // Penny fork: the family's notes, written to Mealie through Home Assistant.
  const saveNote = async (action: 'add' | 'change' | 'remove', index: number | null, text = '') => {
    if (!hass || saving) return;
    setSaving(true);
    try {
      await pennyRecipes(hass, {
        action: 'note', recipe: summary.slug, note_action: action, text,
        ...(index != null ? { which: String(index + 1) } : {}),
      });
      setEditing(null);
      setReload((n) => n + 1);
      say(action === 'remove' ? 'Note removed.' : 'Note saved.');
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'Couldn’t save the note.');
    } finally {
      setSaving(false);
    }
  };

  const plan = async (date: Date, label: string) => {
    if (!r) return;
    setPlanning(false);
    try {
      await postJson('/api/penny/meal-plan', 'POST', { date: dayKeyOf(date), mealType: 'dinner', recipeId: r.id });
      say(`Planned for dinner ${label.toLowerCase()}.`);
    } catch {
      say('Couldn’t add it to the meal plan.');
    }
  };

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i);
    return { d, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long' }) };
  });

  const x = (r || { description: '', hasImage: true, rating: null, totalTime: null, prepTime: null, servings: null, yield: null,
    tags: [], categories: [], dateAdded: null, lastMade: null, timesMade: 0, nextPlanned: null, ...summary }) as RecipeSummary;
  const times = [
    shortTime(x.prepTime) && `Prep ${shortTime(x.prepTime)}`,
    r && shortTime(r.cookTime || r.performTime) && `Cook ${shortTime(r.cookTime || r.performTime)}`,
    shortTime(x.totalTime) && `Total ${shortTime(x.totalTime)}`,
  ].filter(Boolean) as string[];
  const serves = x.servings ? `Serves ${x.servings}` : x.yield;

  return (
    <div className="rc-backdrop" onClick={onClose}>
      <div className="rc-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={x.name}>
        <div className="rc-hero">
          {x.hasImage && x.id ? <img src={recipeImage(x.id, 'original')} alt="" /> : <div className="rc-hero-ph"><ChefHat size={80} /></div>}
          <button type="button" className="rc-close" onClick={onClose} aria-label="Close"><X size={32} /></button>
          <div className="rc-hero-text">
            <h2>{x.name}</h2>
            <div className="rc-facts">
              {times.map((t) => <span key={t}><Clock size={18} />{t}</span>)}
              {serves && <span><Users size={18} />{serves}</span>}
              {x.rating ? <span><Star size={18} fill="currentColor" />{x.rating}</span> : null}
              {r && <span><History size={18} />{madeLine(r.timesMade, r.lastMade, r.nextPlanned)}</span>}
            </div>
          </div>
        </div>

        <div className="rc-body">
          {x.description && <p className="rc-desc">{x.description}</p>}
          {(x.categories.length > 0 || x.tags.length > 0) && (
            <div className="rc-tags">
              {x.categories.map((c) => <span key={`c${c.slug}`} className="cat">{c.name}</span>)}
              {x.tags.map((t) => <span key={`t${t.slug}`}>{t.name}</span>)}
            </div>
          )}

          {r && (
            <div className="rc-actions">
              {actions}
              {hass && <button type="button" onClick={addToGrocery}><ShoppingCart size={22} />Add ingredients to Grocery</button>}
              {planFor !== false && (
                <button type="button" onClick={() => setPlanning((v) => !v)} className={planning ? 'on' : ''}><CalendarPlus size={22} />Plan for dinner</button>
              )}
              {r.orgURL && <span className="rc-src"><ExternalLink size={18} />{new URL(r.orgURL).hostname.replace(/^www\./, '')}</span>}
            </div>
          )}
          {planning && (
            <div className="rc-days">
              {days.map((d) => <button key={d.label} type="button" onClick={() => plan(d.d, d.label)}>{d.label}</button>)}
            </div>
          )}

          {error && <div className="rc-empty">Couldn’t open this recipe.</div>}
          {!r && !error && <div className="rc-empty">Opening the recipe…</div>}
          {r && (
            <div className="rc-cols">
              <section className="rc-ingredients">
                <h3>Ingredients <small>{pantry.size ? 'ticked: in the pantry or on Grocery' : 'tap what you have'}</small></h3>
                <ul>
                  {r.ingredients.map((ing, i) => (
                    <li key={i}>
                      {ing.title && <h4>{ing.title}</h4>}
                      {ing.text && (
                        <button type="button" className={have.has(i) ? 'have' : ''} onClick={() => setHave(flip(have, i))}>
                          <span className="bx">{have.has(i) && <Check size={18} />}</span><span>{ing.text}</span>
                          {pantry.get(ing.text.trim())?.status === 'have' && <span className="rc-pill have">in pantry</span>}
                          {pantry.get(ing.text.trim())?.status === 'on_list' && <span className="rc-pill list">on Grocery</span>}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {r.tools.length > 0 && <p className="rc-tools">You’ll need: {r.tools.map((t) => t.name).join(', ')}</p>}
              </section>
              <section className="rc-steps">
                <h3>Steps</h3>
                <ol>
                  {r.steps.map((s, i) => (
                    <li key={i}>
                      <button type="button" className={doneSteps.has(i) ? 'done' : ''} onClick={() => setDoneSteps(flip(doneSteps, i))}>
                        <span className="n">{doneSteps.has(i) ? <Check size={20} /> : i + 1}</span>
                        <span>{s.title && <b>{s.title}</b>}{s.text}</span>
                      </button>
                    </li>
                  ))}
                </ol>
                {(r.notes.length > 0 || hass) && (
                  <div className="rc-notes">
                    <h3>Our notes</h3>
                    {r.notes.map((n, i) => (
                      editing && editing.index === i ? null : (
                        <div key={i} className="rc-note">
                          <p>{n.title && <b>{n.title}. </b>}{n.text}</p>
                          {hass && (
                            <span className="rc-note-acts">
                              <button type="button" aria-label="Change note" onClick={() => setEditing({ index: i, text: n.text })}><Pencil size={18} /></button>
                              <button type="button" aria-label="Remove note" onClick={() => saveNote('remove', i)}><Trash2 size={18} /></button>
                            </span>
                          )}
                        </div>
                      )
                    ))}
                    {editing && (
                      <div className="rc-note-edit">
                        <textarea
                          value={editing.text}
                          autoFocus
                          rows={3}
                          placeholder="Sub rice for orzo, double the garlic…"
                          onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                        />
                        <div>
                          <button type="button" className="save" disabled={saving || !editing.text.trim()}
                            onClick={() => saveNote(editing.index == null ? 'add' : 'change', editing.index, editing.text.trim())}>
                            {saving ? 'Saving…' : 'Save'}
                          </button>
                          <button type="button" onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                    {hass && !editing && (
                      <button type="button" className="rc-note-add" onClick={() => setEditing({ index: null, text: '' })}><Plus size={18} />Add a note</button>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
        {toast && <div className="rc-toast">{toast}</div>}
      </div>
    </div>
  );
}
