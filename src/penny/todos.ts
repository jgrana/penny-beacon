/** Penny fork: the home screen's to-do lists, read from Home Assistant. */
import { useCallback, useEffect, useState } from 'react';
import type { PennyTaskList } from './config';
import type { Hass } from './useParentHass';

export interface TodoItem { uid: string; summary: string; status: string; due?: string | null; description?: string | null; completed?: string | null }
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

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayFrom = (now: Date, n: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));

export interface TodoGroup { title: string; items: SharedTodo[] }
/** By when they are due, soonest first; what has no date comes last. Empty groups are left out. */
export function groupTodos(todos: SharedTodo[], now: Date): TodoGroup[] {
  const today = dayFrom(now, 0);
  const tomorrow = dayFrom(now, 1);
  const of = (i: SharedTodo) => {
    const d = i.due?.slice(0, 10);
    return !d ? 'Any time' : d < today ? 'Overdue' : d === today ? 'Today' : d === tomorrow ? 'Tomorrow' : 'Coming up';
  };
  return ['Overdue', 'Today', 'Tomorrow', 'Coming up', 'Any time']
    .map((title) => ({ title, items: todos.filter((i) => of(i) === title) })).filter((g) => g.items.length);
}

const HISTORY_DAYS = 14;
const HISTORY_MAX = 40;
/** What was ticked lately, newest first. */
export function recentlyDone(lists: PennyTaskList[], items: Record<string, TodoItem[] | undefined>, now: Date): SharedTodo[] {
  const from = +now - HISTORY_DAYS * 86400000;
  return lists.flatMap((list) => (items[list.entity] || []).filter((i) => i.completed && +new Date(i.completed) >= from).map((i) => ({ ...i, list })))
    .sort((a, b) => +new Date(b.completed!) - +new Date(a.completed!)).slice(0, HISTORY_MAX);
}

/** What has to be written on the other person's list so nothing is lost: words, due date or time, notes. */
export function copyOf(i: TodoItem): Record<string, string> {
  return {
    item: i.summary,
    ...(i.due ? (i.due.length > 10 ? { due_datetime: i.due } : { due_date: i.due }) : {}),
    ...(i.description ? { description: i.description } : {}),
  };
}

export function useTodoLists(hass: Hass, lists: PennyTaskList[]) {
  const [items, setItems] = useState<Record<string, TodoItem[] | null>>({});
  const [finished, setFinished] = useState<Record<string, TodoItem[]>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const sig = lists.map((t) => { const s = hass.states[t.entity]; return s ? s.state + s.last_updated : '-'; }).join('|');

  const load = useCallback(async () => {
    const out: Record<string, TodoItem[] | null> = {};
    const old: Record<string, TodoItem[]> = {};
    await Promise.all(lists.map(async (t) => {
      if (!hass.states[t.entity]) { out[t.entity] = null; return; }
      try {
        const r = await hass.callWS<{ items: TodoItem[] }>({ type: 'todo/item/list', entity_id: t.entity });
        out[t.entity] = (r.items || []).filter((i) => i.status === 'needs_action');
        old[t.entity] = (r.items || []).filter((i) => i.status === 'completed');
      } catch { out[t.entity] = null; }
    }));
    setItems(out);
    setFinished(old);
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

  /** Give a to-do to someone else: it moves to their list. Added there first, so a failure can't lose it. */
  const move = async (item: TodoItem, from: string, to: string) => {
    if (from === to) return;
    const before = items;
    setItems((all) => ({ ...all, [from]: (all[from] || []).filter((i) => i.uid !== item.uid), [to]: [...(all[to] || []), item] }));
    try {
      await hass.callService('todo', 'add_item', copyOf(item), { entity_id: to });
      await hass.callService('todo', 'remove_item', { item: item.uid }, { entity_id: from });
    } catch (e) {
      console.warn('Penny: todo', e);
      setItems(before);
    }
    load();
  };

  const call = async (service: string, entity: string, data: Record<string, unknown>) => {
    try { await hass.callService('todo', service, data, { entity_id: entity }); } finally { void load(); }
  };
  /** Take a tick back. */
  const reopen = (entity: string, uid: string) => {
    setDone((d) => { const n = new Set(d); n.delete(uid); return n; });
    return call('update_item', entity, { item: uid, status: 'needs_action' });
  };
  const add = (entity: string, summary: string, due: string | null) => call('add_item', entity, { item: summary, ...(due ? { due_date: due } : {}) });
  const remove = (entity: string, uid: string) => call('remove_item', entity, { item: uid });
  /** Other words, another day (null: none) or another person. A time of day stays unless the day changes. */
  const change = async (i: SharedTodo, summary: string, due: string | null, to: string) => {
    const moved = (i.due?.slice(0, 10) ?? null) !== due;
    if (to !== i.list.entity) { await move({ ...i, summary, due: moved ? due : i.due }, i.list.entity, to); return; }
    if (summary === i.summary && !moved) return;
    await call('update_item', to, { item: i.uid, ...(summary !== i.summary ? { rename: summary } : {}), ...(moved ? { due_date: due } : {}) });
  };

  return { items, finished, done, complete, move, reopen, add, remove, change };
}
