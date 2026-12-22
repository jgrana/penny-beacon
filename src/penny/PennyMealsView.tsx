/**
 * Penny fork: the meal plan screen, on Mealie's meal plan (the same plan Penny reads
 * and writes by voice). A week of days, breakfast / lunch / dinner per day, photo
 * cards for planned recipes. Tapping an empty slot opens a picker with suggested
 * meals, search and every recipe; tapping a planned meal opens the recipe with
 * Swap and Remove. "Shop for this week" adds the week's ingredients to Grocery.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChefHat, ChevronLeft, ChevronRight, Pizza, Plus, RefreshCw, Search, ShoppingBag, ShoppingCart, Soup, Sparkles, Trash2, Utensils, X,
} from 'lucide-react';
import type { Hass } from './useParentHass';
import {
  RecipeSheet, dayKeyOf, getJson, pennyRecipes, postJson, recipeImage, shortTime, type RecipeSummary,
} from './RecipesView';
import './recipes.css';
import './meals.css';

type MealType = 'breakfast' | 'lunch' | 'dinner';
const SLOTS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
];
const QUICK = ['Leftovers', 'Eating out', 'Takeout', 'Pizza night'];
const GROCERY_LIST = 'todo.shopping_list';

export interface PlanEntry {
  id: number | string;
  date: string;
  mealType: string;
  title: string;
  text: string;
  recipe: { id: string; slug: string; name: string; hasImage: boolean } | null;
}

function startOfWeek(d: Date, weekStartsOn: 0 | 1) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() - weekStartsOn + 7) % 7));
  return x;
}
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Day-seeded shuffle, so suggestions stay put while the screen is open but change daily. */
function seeded<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let s = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Recipes not planned this week and not made in the last two weeks, best rated first. */
export function suggestMeals(all: RecipeSummary[], plannedIds: Set<string>, mealType: string, today = new Date(), count = 6) {
  const fresh = all.filter((r) => !plannedIds.has(r.id)
    && !(r.lastMade && today.getTime() - new Date(r.lastMade).getTime() < 14 * 86400000));
  const tagged = fresh.filter((r) => [...r.tags, ...r.categories].some((t) => t.name.toLowerCase().includes(mealType)));
  const pool = mealType !== 'dinner' && tagged.length >= 2 ? tagged : fresh;
  const seed = Number(dayKeyOf(today).replace(/-/g, ''));
  const shuffled = seeded(pool, seed + mealType.length);
  return shuffled.sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, count);
}

export function PennyMealsView({ hass, weekStartsOn = 0 }: { hass: Hass | null; weekStartsOn?: 0 | 1 }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ date: string; mealType: MealType; replace?: PlanEntry } | null>(null);
  const [open, setOpen] = useState<PlanEntry | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const week0 = useMemo(() => addDays(startOfWeek(new Date(), weekStartsOn), weekOffset * 7), [weekOffset, weekStartsOn]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week0, i)), [week0]);
  const todayKey = dayKeyOf(new Date());

  const say = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(null), 3500); };

  const load = useCallback(async () => {
    try {
      const body = await getJson<{ entries: PlanEntry[] }>(
        `/api/penny/meal-plan?start=${dayKeyOf(days[0])}&end=${dayKeyOf(days[6])}`,
      );
      setEntries(body.entries);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [days]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(load, 60000);
    return () => window.clearInterval(id);
  }, [load]);
  useEffect(() => {
    getJson<{ items: RecipeSummary[] }>('/api/penny/recipes?perPage=100&sort=name')
      .then((b) => setRecipes(b.items)).catch(() => setRecipes([]));
  }, []);

  const add = async (date: string, mealType: MealType, pick: { recipeId?: string; title?: string }, replace?: PlanEntry) => {
    setPicking(null);
    setBusy(true);
    try {
      if (replace) await postJson(`/api/penny/meal-plan/${encodeURIComponent(String(replace.id))}`, 'DELETE');
      await postJson('/api/penny/meal-plan', 'POST', { date, mealType, ...pick });
      await load();
    } catch {
      say('Couldn’t update the meal plan.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: PlanEntry) => {
    setOpen(null);
    setBusy(true);
    try {
      await postJson(`/api/penny/meal-plan/${encodeURIComponent(String(e.id))}`, 'DELETE');
      await load();
      say(`Removed ${e.title || 'the meal'}.`);
    } catch {
      say('Couldn’t remove it.');
    } finally {
      setBusy(false);
    }
  };

  // Every ingredient of the week's planned recipes, once each, onto the Grocery list.
  const shopWeek = async () => {
    if (!hass) return;
    const planned = entries.filter((e) => e.recipe && e.date >= todayKey);
    if (!planned.length) { say('Nothing planned from here to the end of the week.'); return; }
    setBusy(true);
    // Penny fork: penny-view-assist shops against the pantry (staples in stock stay off the list).
    try {
      const keys = planned.map((e) => e.date).sort();
      const res = await pennyRecipes<{ added_to_grocery: string[]; already_have: string[]; already_on_list: string[] }>(
        hass, { action: 'shop', start: keys[0], end: keys[keys.length - 1] });
      const added = res.added_to_grocery.length;
      const have = res.already_have.length;
      say(added
        ? `Added ${added} ingredient${added === 1 ? '' : 's'} from ${planned.length} meals to Grocery${have ? `, left off ${have} we have` : ''}.`
        : `Everything is already on Grocery${have ? ' or in the pantry' : ''}.`);
      setBusy(false);
      return;
    } catch {
      // No penny-view-assist: add every ingredient as before.
    }
    try {
      const seen = new Set<string>();
      const items: { text: string; recipe: string }[] = [];
      for (const e of planned) {
        const r = await getJson<{ ingredients: { title: string | null; text: string }[] }>(`/api/penny/recipes/${encodeURIComponent(e.recipe!.slug)}`);
        for (const ing of r.ingredients) {
          const key = ing.text.toLowerCase().trim();
          if (!ing.text || ing.title || seen.has(key)) continue;
          seen.add(key);
          items.push({ text: ing.text, recipe: e.recipe!.name });
        }
      }
      const existing = await hass.callWS<{ items: { summary: string; status: string }[] }>({ type: 'todo/item/list', entity_id: GROCERY_LIST });
      const have = new Set(existing.items.filter((i) => i.status === 'needs_action').map((i) => i.summary.toLowerCase().trim()));
      const fresh = items.filter((i) => !have.has(i.text.toLowerCase().trim()));
      for (const i of fresh) {
        await hass.callService('todo', 'add_item', { item: i.text, description: `For ${i.recipe}` }, { entity_id: GROCERY_LIST });
      }
      say(fresh.length ? `Added ${fresh.length} ingredients from ${planned.length} meals to Grocery.` : 'Everything is already on the Grocery list.');
    } catch {
      say('Couldn’t add the ingredients.');
    } finally {
      setBusy(false);
    }
  };

  const plannedIds = useMemo(() => new Set(entries.map((e) => e.recipe?.id).filter(Boolean) as string[]), [entries]);
  const label = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long' });
  const range = `${days[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString('en-US',
    days[0].getMonth() === days[6].getMonth() ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;

  return (
    <div className="rc-view mp-view">
      <header className="rc-head mp-head">
        <div className="rc-title">
          <h1>Meal plan</h1>
          <span>{range}</span>
        </div>
        <div className="mp-nav">
          <button type="button" onClick={() => setWeekOffset((w) => w - 1)} aria-label="Previous week"><ChevronLeft size={28} /></button>
          <button type="button" className={weekOffset === 0 ? 'on' : ''} onClick={() => setWeekOffset(0)}>This week</button>
          <button type="button" onClick={() => setWeekOffset((w) => w + 1)} aria-label="Next week"><ChevronRight size={28} /></button>
        </div>
        {hass && (
          <button type="button" className="mp-shop" onClick={shopWeek} disabled={busy}>
            <ShoppingCart size={22} />Shop for this week
          </button>
        )}
      </header>

      {error && (
        <div className="rc-empty">
          {error === 'not_configured' ? 'Mealie is not set up in this app yet.' : 'Couldn’t reach the meal plan.'}
          <button type="button" className="rc-chip" onClick={load}><RefreshCw size={18} />Try again</button>
        </div>
      )}

      <div className="rc-scroll mp-scroll">
        <div className="mp-cols">
          <div />
          {SLOTS.map((s) => <div key={s.id} className="mp-colhead">{s.label}</div>)}
        </div>
        {days.map((d) => {
          const key = dayKeyOf(d);
          const dayEntries = entries.filter((e) => e.date === key);
          const extras = dayEntries.filter((e) => !SLOTS.some((s) => s.id === e.mealType));
          return (
            <div key={key} className={`mp-day ${key === todayKey ? 'today' : ''} ${key < todayKey ? 'past' : ''}`}>
              <div className="mp-dayhead">
                <b>{label(d)}</b>
                <span>{d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
              </div>
              {SLOTS.map((s) => {
                const here = dayEntries.filter((e) => e.mealType === s.id || (s.id === 'dinner' && extras.includes(e)));
                return (
                  <div key={s.id} className="mp-slot">
                    {here.map((e) => (
                      <button key={String(e.id)} type="button" className="mp-meal" onClick={() => setOpen(e)}>
                        <div className="mp-thumb">
                          {e.recipe?.hasImage ? <img src={recipeImage(e.recipe.id, 'min')} alt="" loading="lazy" /> : <ChefHat size={28} />}
                        </div>
                        <span>{e.title || e.recipe?.name}{s.id === 'dinner' && e.mealType !== 'dinner' ? ` (${e.mealType})` : ''}</span>
                      </button>
                    ))}
                    {here.length === 0 && (
                      <button type="button" className="mp-add" onClick={() => setPicking({ date: key, mealType: s.id })} aria-label={`Add ${s.label} on ${label(d)}`}>
                        <Plus size={26} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {picking && (
        <MealPicker
          title={`${SLOTS.find((s) => s.id === picking.mealType)?.label} · ${label(new Date(`${picking.date}T12:00:00`))}`}
          recipes={recipes}
          suggestions={suggestMeals(recipes, plannedIds, picking.mealType)}
          onPick={(pick) => add(picking.date, picking.mealType, pick, picking.replace)}
          onClear={picking.replace ? () => { const e = picking.replace as PlanEntry; setPicking(null); remove(e); } : undefined}
          onClose={() => setPicking(null)}
        />
      )}

      {open && open.recipe && (
        <div className="rc-embed">
          <RecipeSheet
            summary={{ id: open.recipe.id, slug: open.recipe.slug, name: open.recipe.name, hasImage: open.recipe.hasImage }}
            hass={hass}
            planFor={false}
            onClose={() => setOpen(null)}
            actions={(
              <>
                <button type="button" onClick={() => { const e = open; setOpen(null); setPicking({ date: e.date, mealType: (SLOTS.find((s) => s.id === e.mealType)?.id || 'dinner'), replace: e }); }}>
                  <RefreshCw size={22} />Swap
                </button>
                <button type="button" className="danger" onClick={() => remove(open)}><Trash2 size={22} />Remove from plan</button>
              </>
            )}
          />
        </div>
      )}
      {open && !open.recipe && (
        <div className="rc-backdrop" onClick={() => setOpen(null)}>
          <div className="mp-note" onClick={(e) => e.stopPropagation()}>
            <h2>{open.title}</h2>
            <div className="mp-note-btns">
              <button type="button" onClick={() => { const e = open; setOpen(null); setPicking({ date: e.date, mealType: (SLOTS.find((s) => s.id === e.mealType)?.id || 'dinner'), replace: e }); }}>
                <RefreshCw size={22} />Swap
              </button>
              <button type="button" className="danger" onClick={() => remove(open)}><Trash2 size={22} />Remove</button>
              <button type="button" onClick={() => setOpen(null)}><X size={22} />Close</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="rc-toast mp-toast">{toast}</div>}
    </div>
  );
}

/** An icon for the days nobody cooks a saved recipe. */
export function NoteIcon({ title, size, className }: { title: string; size: number; className?: string }) {
  const Icon = /eating out|restaurant|reservation/i.test(title) ? Utensils : /takeout|take-out|delivery|order in/i.test(title) ? ShoppingBag
    : /leftover/i.test(title) ? Soup : /pizza/i.test(title) ? Pizza : ChefHat;
  return <Icon size={size} className={className} />;
}

/* ------------------------------------------------------------------ picker */
export function MealPicker({ title, recipes, suggestions, onPick, onClear, onClose }: {
  title: string;
  recipes: RecipeSummary[];
  suggestions: RecipeSummary[];
  onPick: (pick: { recipeId?: string; title?: string }) => void;
  /** Offered when the day already has something planned. */
  onClear?: () => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [other, setOther] = useState('');
  const query = q.trim().toLowerCase();
  const shown = query
    ? recipes.filter((r) => r.name.toLowerCase().includes(query) || r.tags.some((t) => t.name.toLowerCase().includes(query)))
    : recipes;

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const card = (r: RecipeSummary, big = false) => (
    <button key={r.id} type="button" className={`rc-card ${big ? 'big' : ''}`} onClick={() => onPick({ recipeId: r.id })}>
      <div className="rc-img">
        {r.hasImage ? <img src={recipeImage(r.id, 'min')} alt="" loading="lazy" /> : <ChefHat size={40} />}
      </div>
      <div className="rc-meta">
        <b>{r.name}</b>
        <span>{[shortTime(r.totalTime), r.tags.slice(0, 2).map((t) => t.name).join(' · ')].filter(Boolean).join(' · ')}</span>
      </div>
    </button>
  );

  return (
    <div className="rc-backdrop" onClick={onClose}>
      <div className="rc-sheet mp-picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header className="mp-picker-head">
          <h2>{title}</h2>
          <button type="button" className="rc-close mp-x" onClick={onClose} aria-label="Close"><X size={32} /></button>
        </header>
        <div className="mp-quick">
          {QUICK.map((qk) => <button key={qk} type="button" onClick={() => onPick({ title: qk })}><NoteIcon title={qk} size={26} />{qk}</button>)}
          {onClear && <button type="button" className="danger" onClick={onClear}><Trash2 size={26} />Clear</button>}
        </div>
        <div className="mp-picker-tools">
          <label className="rc-search">
            <Search size={24} />
            <input type="search" placeholder="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={22} /></button>}
          </label>
        </div>
        <div className="rc-body">
          {!query && suggestions.length > 0 && (
            <>
              <h3 className="mp-h3"><Sparkles size={22} />Suggested</h3>
              <div className="rc-grid mp-suggest">{suggestions.map((r) => card(r, true))}</div>
            </>
          )}
          <h3 className="mp-h3">Something else</h3>
          <div className="mp-other">
            <form className="mp-other-form" onSubmit={(e) => { e.preventDefault(); if (other.trim()) onPick({ title: other.trim() }); }}>
              <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Type a meal" />
              <button type="submit" className="rc-chip on" disabled={!other.trim()}>Add</button>
            </form>
          </div>
          <h3 className="mp-h3">{query ? `${shown.length} found` : 'All recipes'}</h3>
          <div className="rc-grid">{shown.map((r) => card(r))}</div>
          {!shown.length && <div className="rc-empty">No recipes match.</div>}
        </div>
      </div>
    </div>
  );
}
