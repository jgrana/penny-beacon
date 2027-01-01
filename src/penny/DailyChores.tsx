/**
 * Penny fork: chores that come back every day, as big buttons on the home screen. Tap to mark
 * one done, tap again to take it back. Which ones there are is `daily_chores` in config.ts.
 *
 * What was done is kept on Beacon's server as one small record with the day it belongs to, so
 * every screen shows the same and a new day starts empty by itself. The day changes at
 * Settings > Chores > Daily Reset Time (midnight unless set), like Beacon's own chores.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check } from 'lucide-react';
import { loadData, loadDataSync, saveData } from '../api/beacon-store';
import { getChoreResetTime, subscribeChoreResetTime } from '../api/chore-reset-time';
import { choreDayKey } from '../api/date-keys';
import { useTickingNow } from '../hooks/useLocalCalendarDay';
import type { PennyDailyChore } from './config';
import './daily-chores.css';

export const DAILY_KEY = 'penny_daily_chores';
const REFRESH_MS = 30 * 1000;

export interface DailyRecord { day: string; done: string[] }
const EMPTY: DailyRecord = { day: '', done: [] };

/** What is done on `day`: nothing, when the record is from another day. */
export function doneOn(record: DailyRecord | null | undefined, day: string): string[] {
  return record?.day === day && Array.isArray(record.done) ? record.done : [];
}

export function withChore(record: DailyRecord | null | undefined, day: string, id: string, done: boolean): DailyRecord {
  const others = doneOn(record, day).filter((x) => x !== id);
  return { day, done: done ? [...others, id] : others };
}

export function useDailyChores() {
  const resetTime = useSyncExternalStore(subscribeChoreResetTime, getChoreResetTime, getChoreResetTime);
  const day = choreDayKey(useTickingNow(REFRESH_MS), null, resetTime);
  const [record, setRecord] = useState<DailyRecord>(() => loadDataSync(DAILY_KEY, EMPTY));
  // Taps are saved one after the other, and what is read meanwhile is older than what is on screen.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const saving = useRef(0);
  const taps = useRef(0);

  const refresh = useCallback(async () => {
    const before = taps.current;
    const next = await loadData(DAILY_KEY, EMPTY);
    if (!saving.current && before === taps.current) setRecord(next);
  }, []);

  // Somebody may have ticked one on another screen.
  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  const set = useCallback((id: string, done: boolean) => {
    const today = choreDayKey(undefined, null, getChoreResetTime());
    setRecord((r) => withChore(r, today, id, done));
    taps.current += 1;
    saving.current += 1;
    queue.current = queue.current
      .then(async () => saveData(DAILY_KEY, withChore(await loadData(DAILY_KEY, EMPTY), today, id, done), { awaitServer: true }))
      .catch((e) => console.warn('Penny: daily chores', e))
      .finally(() => { saving.current -= 1; });
  }, []);

  return { done: doneOn(record, day), set };
}

export function DailyChores({ chores }: { chores: PennyDailyChore[] }) {
  const { done, set } = useDailyChores();
  if (!chores.length) return null;
  return (
    <div className="ph-daily" role="group" aria-label="Every day">
      {chores.map((c) => {
        const on = done.includes(c.id);
        return (
          <button key={c.id} type="button" className={`ph-card dc ${on ? 'done' : ''}`} aria-pressed={on} onClick={() => set(c.id, !on)}>
            <span className="bx">{on && <Check size={28} strokeWidth={3.5} />}</span>
            <span className="tx">{c.name}</span>
            {c.emoji && <span className="em" aria-hidden="true">{c.emoji}</span>}
          </button>
        );
      })}
    </div>
  );
}
