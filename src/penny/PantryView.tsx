/* Penny fork: the family's staples (Grocy), from sensor.penny_pantry.
   Low staples first, then by group. − marks one used, + one bought; both go through
   view_assist.penny_pantry, which also puts low staples on the Grocery list and ticks
   bought ones off. */
import { useMemo, useState } from 'react';
import { Minus, Package, Plus, ShoppingCart } from 'lucide-react';
import type { Hass } from './useParentHass';
import './pantry.css';

export interface PantryItem {
  id: number;
  name: string;
  amount: number;
  min: number;
  unit: string;
  unit_plural: string;
  location: string;
  group: string;
  low: boolean;
  staple: boolean;
}

export const PANTRY_SENSOR = 'sensor.penny_pantry';

/** Low staples first (as their own section), then the rest by group. */
export function pantrySections(items: PantryItem[]): { title: string; low: boolean; items: PantryItem[] }[] {
  const low = items.filter((i) => i.low && i.staple);
  const rest = items.filter((i) => !(i.low && i.staple));
  const groups = new Map<string, PantryItem[]>();
  for (const i of rest) {
    const g = i.group || 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(i);
  }
  const out = [] as { title: string; low: boolean; items: PantryItem[] }[];
  if (low.length) out.push({ title: 'Running low', low: true, items: low });
  for (const [title, list] of groups) out.push({ title, low: false, items: list.sort((a, b) => a.name.localeCompare(b.name)) });
  return out;
}

export function fmtAmount(i: Pick<PantryItem, 'amount' | 'unit' | 'unit_plural'>): string {
  const n = Number(i.amount) || 0;
  const unit = (n === 1 ? i.unit : i.unit_plural || i.unit || '').toLowerCase();
  const plural = n === 1 || !unit || /s$/.test(unit) || unit === i.unit_plural?.toLowerCase() ? unit : `${unit}s`;
  return `${n} ${n === 1 ? unit : plural}`.trim();
}

export function PantryView({ hass, onOpenGrocery }: { hass: Hass | null; onOpenGrocery?: () => void }) {
  const sensor = hass?.states[PANTRY_SENSOR];
  const items = (sensor?.attributes.items as PantryItem[] | undefined) || [];
  const sections = useMemo(() => pantrySections(items), [items]);
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);

  const change = async (item: PantryItem, action: 'used' | 'bought') => {
    if (!hass || busy[item.id]) return;
    setBusy((b) => ({ ...b, [item.id]: true }));
    try {
      const res = await (hass.callService as any)(
        'view_assist', 'penny_pantry', { action: 'update', items: [{ name: item.name, action, amount: 1 }] },
        undefined, false, true,
      );
      const r = res?.response || {};
      const added: string[] = r.added_to_grocery || [];
      const ticked: string[] = r.ticked_off_grocery || [];
      if (added.length) setToast(`${added.join(', ')} added to Grocery`);
      else if (ticked.length) setToast(`${ticked.join(', ')} ticked off Grocery`);
      if (added.length || ticked.length) window.setTimeout(() => setToast(null), 3500);
    } catch (e) {
      console.warn('Penny: pantry', e);
      setToast('Could not reach Grocy');
      window.setTimeout(() => setToast(null), 3500);
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[item.id]; return n; });
    }
  };

  const lowCount = items.filter((i) => i.low && i.staple).length;
  return (
    <div className="pt-view">
      <div className="pt-head">
        <div className="pt-title">
          <h1>Pantry</h1>
          <span>
            {!sensor ? 'Grocy is not connected' : lowCount ? `${lowCount} running low` : 'Everything stocked'}
            {' · '}Say “Hey Penny, we’re out of milk”
          </span>
        </div>
        {onOpenGrocery && (
          <button type="button" className="pt-grocery" onClick={onOpenGrocery}><ShoppingCart size={26} /> Grocery</button>
        )}
      </div>
      <div className="pt-scroll">
        {!items.length && (
          <div className="pt-empty"><Package size={48} /><b>No staples yet</b><span>Add them in Grocy (Home Assistant sidebar).</span></div>
        )}
        {sections.map((s) => (
          <section key={s.title} className={`pt-sec ${s.low ? 'low' : ''}`}>
            <h2>{s.title}</h2>
            <div className="pt-grid">
              {s.items.map((i) => (
                <div key={i.id} className={`pt-item ${i.low && i.staple ? 'low' : ''} ${busy[i.id] ? 'busy' : ''}`}>
                  <div className="nm">
                    <b>{i.name}</b>
                    <span>{fmtAmount(i)}{i.staple ? ` · keep ${i.min}` : ''}</span>
                  </div>
                  <button type="button" className="b minus" aria-label={`Used one ${i.name}`} disabled={!i.amount}
                    onClick={() => change(i, 'used')}><Minus size={28} /></button>
                  <button type="button" className="b plus" aria-label={`Bought one ${i.name}`}
                    onClick={() => change(i, 'bought')}><Plus size={28} /></button>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {toast && <div className="pt-toast">{toast}</div>}
    </div>
  );
}
