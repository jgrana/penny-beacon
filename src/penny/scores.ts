/** Penny fork: finished to-dos for the leaderboard, read from the Home Assistant lists the dashboard shows. */
import { useEffect, useState } from 'react';
import { localDayKey } from '../api/date-keys';
import { PENNY_DEFAULTS, type PennyTaskList } from './config';
import { ask } from './useResearch';
import type { Hass } from './useParentHass';

/** One finished to-do: whose list it was on (a family member's name) and when it was ticked. */
export interface DoneTodo { member: string; at: string }

/** The people's lists. Groceries have nobody, so they don't score. */
const LISTS = PENNY_DEFAULTS.tasks.filter((t) => t.member);

export async function readDoneTodos(hass: Hass, lists: PennyTaskList[] = LISTS): Promise<DoneTodo[]> {
  const found = await Promise.all(lists.filter((l) => l.member && hass.states[l.entity]).map(async (l) => {
    try {
      const r = await ask<Record<string, { items?: { completed?: string | null }[] }>>(
        hass, 'get_items', { entity_id: l.entity, status: ['completed'] }, 'todo',
      );
      return (r[l.entity]?.items || []).flatMap((i) => (i.completed ? [{ member: l.member!, at: i.completed }] : []));
    } catch (e) {
      console.warn('Penny: finished to-dos', e);
      return [];
    }
  }));
  return found.flat();
}

/** How many each person finished from `start` up to and including `end` (local days, YYYY-MM-DD). */
export function countTodos(todos: DoneTodo[], start: string, end: string): Map<string, number> {
  const n = new Map<string, number>();
  for (const t of todos) {
    const day = localDayKey(t.at);
    if (day >= start && day <= end) n.set(t.member, (n.get(t.member) || 0) + 1);
  }
  return n;
}

/** Read each time the leaderboard opens. Undefined outside Home Assistant: then it counts chores only, as upstream does. */
export function useDoneTodos(hass: Hass | null, open: boolean): DoneTodo[] | undefined {
  const [todos, setTodos] = useState<DoneTodo[]>([]);
  const on = hass !== null;
  useEffect(() => {
    if (!open || !hass) return undefined;
    let gone = false;
    void readDoneTodos(hass).then((t) => { if (!gone) setTodos(t); });
    return () => { gone = true; };
    // `hass` is a new object at every state change; once per opening is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, on]);
  return on ? todos : undefined;
}
