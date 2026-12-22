/** Penny fork: the home screen's to-do lists, read from Home Assistant. */
import { useCallback, useEffect, useState } from 'react';
import type { PennyTaskList } from './config';
import type { Hass } from './useParentHass';

export interface TodoItem { uid: string; summary: string; status: string; due?: string | null }
export interface SharedTodo extends TodoItem { list: PennyTaskList }

/** Every person's open to-dos as one list: anything with a due date first, soonest on top, then list by list. */
export function mergeTodos(lists: PennyTaskList[], items: Record<string, TodoItem[] | null | undefined>): SharedTodo[] {
  const all = lists.flatMap((list) => (items[list.entity] || []).map((i) => ({ ...i, list })));
  const key = (i: SharedTodo) => (i.due ? i.due.slice(0, 10) : '9999');
  return all.map((i, n) => ({ i, n })).sort((a, b) => key(a.i).localeCompare(key(b.i)) || a.n - b.n).map((x) => x.i);
}

/** "Overdue", "Today", "Tomorrow", a weekday this week, else a date. */
export function dueLabel(due: string | null | undefined, now: Date): string | null {
  if (!due) return null;
  const [y, m, d] = due.slice(0, 10).split('-').map(Number);
  const day = new Date(y, m - 1, d);
  const n = Math.round((+day - +new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  if (n < 0) return 'Overdue';
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return day.toLocaleDateString('en-US', n < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
}

export function useTodoLists(hass: Hass, lists: PennyTaskList[]) {
  const [items, setItems] = useState<Record<string, TodoItem[] | null>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const sig = lists.map((t) => { const s = hass.states[t.entity]; return s ? s.state + s.last_updated : '-'; }).join('|');

  const load = useCallback(async () => {
    const out: Record<string, TodoItem[] | null> = {};
    await Promise.all(lists.map(async (t) => {
      if (!hass.states[t.entity]) { out[t.entity] = null; return; }
      try {
        const r = await hass.callWS<{ items: TodoItem[] }>({ type: 'todo/item/list', entity_id: t.entity });
        out[t.entity] = (r.items || []).filter((i) => i.status === 'needs_action');
      } catch { out[t.entity] = null; }
    }));
    setItems(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, hass.callWS]);

  useEffect(() => { load(); }, [sig, load]);

  const complete = (entity: string, uid: string) => {
    if (done.has(uid)) return;
    setDone((d) => new Set(d).add(uid));
    hass.callService('todo', 'update_item', { item: uid, status: 'completed' }, { entity_id: entity })
      .catch((e) => console.warn('Penny: todo', e))
      .finally(() => window.setTimeout(() => {
        setDone((d) => { const n = new Set(d); n.delete(uid); return n; });
        load();
      }, 1200));
  };

  return { items, done, complete };
}
