/**
 * Penny fork: the next seven dinners on the home screen, from the same Mealie meal
 * plan as the Meals screen and Penny's voice. Starts at tonight, so an eaten dinner
 * never takes a place. Tap a dinner for the recipe (Swap, Eating out, Clear), tap an
 * empty day to pick one from the suggestions.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Plus, RefreshCw, Trash2, Utensils, UtensilsCrossed, X } from 'lucide-react';
import { usePennyOpen, type Hass } from './useParentHass';
import { RecipeSheet, dayKeyOf, getJson, postJson, recipeImage, type RecipeSummary } from './RecipesView';
import { MealPicker, NoteIcon, suggestMeals, type PlanEntry } from './PennyMealsView';
import './recipes.css';
import './meals.css';
import './dinner-strip.css';

export const DINNER_DAYS = 7;
const NOT_DINNER = new Set(['breakfast', 'lunch', 'snack', 'drink', 'dessert']);

/** Everything planned for that evening: the dinner and any sides, not breakfast or lunch. */
export function eveningOf(entries: PlanEntry[], date: string): PlanEntry[] {
  return entries.filter((e) => e.date === date && !NOT_DINNER.has(e.mealType));
}

export interface DinnerDay { key: string; date: Date; label: string; main: PlanEntry | null; more: number }

/** One slot per day from `today`: the planned dinner first, then sides counted as "+n". */
export function dinnerDays(entries: PlanEntry[], today: Date, count = DINNER_DAYS): DinnerDay[] {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const key = dayKeyOf(date);
    const here = eveningOf(entries, key)
      .sort((a, b) => Number(b.mealType === 'dinner') - Number(a.mealType === 'dinner'));
    return {
      key, date, main: here[0] || null, more: Math.max(0, here.length - 1),
      label: i === 0 ? 'Tonight' : date.toLocaleDateString('en-US', { weekday: 'short' }),
    };
  });
}

export function DinnerStrip({ hass, onOpenMeals }: { hass: Hass; onOpenMeals?: () => void }) {
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [today, setToday] = useState(() => new Date());
  const [picking, setPicking] = useState<{ date: string; replace?: PlanEntry } | null>(null);
  const [open, setOpen] = useState<PlanEntry | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const now = new Date();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + DINNER_DAYS - 1);
    setToday((t) => (dayKeyOf(t) === dayKeyOf(now) ? t : now));
    try {
      const body = await getJson<{ entries: PlanEntry[] }>(`/api/penny/meal-plan?start=${dayKeyOf(now)}&end=${dayKeyOf(end)}`);
      setEntries(body.entries);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 60000);
    return () => window.clearInterval(id);
  }, [load]);
  // Penny's meal plan scripts fire this after a change, so it shows at once.
  usePennyOpen(hass, ({ view }) => { if (view === 'refresh_meals') load(); });

  const pick = (date: string, replace?: PlanEntry) => {
    setOpen(null);
    setPicking({ date, replace });
    getJson<{ items: RecipeSummary[] }>('/api/penny/recipes?perPage=100&sort=name')
      .then((b) => setRecipes(b.items)).catch(() => { /* free text still works */ });
  };
  const say = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(null), 3500); };
  const change = async (work: () => Promise<unknown>) => {
    try { await work(); } catch { say('Couldn’t update the meal plan.'); }
    await load();
  };
  const del = (e: PlanEntry) => postJson(`/api/penny/meal-plan/${encodeURIComponent(String(e.id))}`, 'DELETE');

  // "Eating out" and "Clear" mean the whole evening, sides included.
  const clearDay = async (date: string) => { for (const e of eveningOf(entries, date)) await del(e); };
  const replaceDay = async (date: string, p: { recipeId?: string; title?: string }) => {
    const old = eveningOf(entries, date);
    await postJson('/api/penny/meal-plan', 'POST', { date, mealType: 'dinner', ...p });
    for (const e of old) await del(e);
  };

  const days = useMemo(() => dinnerDays(entries, today), [entries, today]);
  const plannedIds = useMemo(() => new Set(entries.map((e) => e.recipe?.id).filter(Boolean) as string[]), [entries]);

  const buttons = (e: PlanEntry) => (
    <>
      <button type="button" onClick={() => pick(e.date, e)}><RefreshCw size={22} />Swap</button>
      {e.title !== 'Eating out' && (
        <button type="button" onClick={() => { setOpen(null); change(() => replaceDay(e.date, { title: 'Eating out' })); }}><Utensils size={22} />Eating out</button>
      )}
      <button type="button" className="danger" onClick={() => { setOpen(null); change(() => clearDay(e.date)); }}><Trash2 size={22} />Clear</button>
    </>
  );

  return (
    <div className="ph-card ph-dinners">
      <div className="hd">
        <UtensilsCrossed size={22} /><b>Dinners</b>
        {failed && <span>Can’t reach the meal plan right now</span>}
        {onOpenMeals && <button type="button" onClick={onOpenMeals}>Meal plan<ChevronRight size={20} /></button>}
      </div>
      <div className="days">
        {days.map((d) => {
          const name = d.main ? d.main.title || d.main.recipe?.name || 'Planned' : '';
          const photo = d.main?.recipe?.hasImage ? recipeImage(d.main.recipe.id, 'min') : null;
          return (
            <button
              key={d.key}
              type="button"
              className={`dn ${d.main ? '' : 'none'} ${photo ? 'photo' : ''} ${d.label === 'Tonight' ? 'tonight' : ''}`}
              onClick={() => (d.main ? setOpen(d.main) : pick(d.key))}
              aria-label={`${d.label}: ${name || 'nothing planned, add a dinner'}`}
            >
              {photo && <img src={photo} alt="" />}
              <span className="day">{d.label}</span>
              {d.main ? <>{!photo && <NoteIcon title={name} className="ic" size={34} />}<span className="nm">{name}{d.more ? ` +${d.more}` : ''}</span></>
                : <Plus className="ic" size={32} />}
            </button>
          );
        })}
      </div>

      {(picking || open || toast) && createPortal(
        <div className="rc-view mp-view ds-dialogs">
          {picking && (
            <MealPicker
              title={`Dinner · ${new Date(`${picking.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' })}`}
              recipes={recipes}
              suggestions={suggestMeals(recipes, plannedIds, 'dinner')}
              onClose={() => setPicking(null)}
              onClear={picking.replace ? () => { const { date } = picking; setPicking(null); change(() => clearDay(date)); } : undefined}
              onPick={(p) => {
                const { date, replace } = picking;
                setPicking(null);
                change(async () => {
                  if (p.title && replace) { await replaceDay(date, p); return; }
                  await postJson('/api/penny/meal-plan', 'POST', { date, mealType: 'dinner', ...p });
                  if (replace) await del(replace);
                });
              }}
            />
          )}
          {open?.recipe && (
            <div className="rc-embed">
              <RecipeSheet summary={open.recipe} hass={hass} planFor={false} onClose={() => setOpen(null)} actions={buttons(open)} />
            </div>
          )}
          {open && !open.recipe && (
            <div className="rc-backdrop" onClick={() => setOpen(null)}>
              <div className="mp-note" onClick={(e) => e.stopPropagation()}>
                <h2>{open.title}</h2>
                <div className="mp-note-btns">{buttons(open)}<button type="button" onClick={() => setOpen(null)}><X size={22} />Close</button></div>
              </div>
            </div>
          )}
          {toast && <div className="rc-toast mp-toast">{toast}</div>}
        </div>, document.body)}
    </div>
  );
}
