/**
 * Penny fork: the child's own screen, opened with the child's avatar at the top right of the dashboard.
 * Childcare for the next seven days (from the calendars), the child's own meals (not the family's Mealie
 * plan) and the open to-dos that are about the child.
 */
import { useEffect, useMemo, useState } from 'react';
import { Baby, ListTodo, Plus, SlidersHorizontal, Trash2, UtensilsCrossed, X } from 'lucide-react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { PENNY_DEFAULTS } from './config';
import { avatarPhoto, careDays, isCare, isChildTodo, mealIdeas, SLOTS, useChildData, withMeal, type Slot } from './child';
import { dueLabel, mergeTodos, useTodoLists } from './todos';
import type { Hass } from './useParentHass';
import './child.css';

const LISTS = PENNY_DEFAULTS.tasks.filter((t) => t.member); // groceries belong to nobody
const MAX_EVENTS = 4;

export function ChildView({ hass, child, events }: { hass: Hass; child: FamilyMember; events: CalendarEvent[] }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);
  const { data, failed, change } = useChildData(child.id);
  const { items, done, complete } = useTodoLists(hass, LISTS);
  const [meal, setMeal] = useState<{ day: string; slot: Slot; title: string } | null>(null);
  const [wording, setWording] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const words = useMemo(() => data?.words || [], [data]);
  const days = useMemo(() => careDays(events.filter((e) => isCare(e, child, words)), now), [events, child, words, now]);
  const todos = mergeTodos(LISTS, items).filter((i) => isChildTodo(i.summary, child, words));
  const loaded = LISTS.some((l) => items[l.entity]);
  const reading = LISTS.some((l) => items[l.entity] === undefined);

  const save = (edit: Parameters<typeof change>[0]) => {
    change(edit).catch((e) => {
      console.warn('Penny: child', e);
      setToast('Couldn’t save that. Try again.');
      window.setTimeout(() => setToast(null), 3500);
    });
  };
  const setMealTo = (text: string) => {
    if (!meal) return;
    const { day, slot } = meal;
    setMeal(null);
    save((d) => ({ ...d, meals: withMeal(d.meals, day, slot, text, new Date()) }));
  };

  const photo = avatarPhoto(child);
  const dayName = (d: Date, i: number, style: 'short' | 'long') => (i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: style }));

  return (
    <div className="ch-view">
      <header className="ch-head">
        <div className="av" style={{ borderColor: child.color, background: `${child.color}38` }}>{photo ? <img src={photo} alt="" /> : child.avatar || child.name[0]}</div>
        <h1>{child.name}</h1>
        <span>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</span>
      </header>

      <section className="ch-card ch-care" aria-label="Childcare">
        <div className="hd">
          <Baby size={30} /><h2>Childcare</h2>
          <button type="button" onClick={() => setWording(true)} disabled={!data}><SlidersHorizontal size={22} />What to show</button>
        </div>
        <div className="days">
          {days.map((d, i) => (
            <div key={d.key} className={i === 0 ? 'day today' : 'day'}>
              <b>{i === 0 ? 'Today' : d.date.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}</b>
              {d.events.slice(0, MAX_EVENTS).map((e) => <div key={`${e.id}|${e.time}`} className="ev"><span>{e.title}</span><small>{e.time}</small></div>)}
              {d.events.length > MAX_EVENTS && <small>+{d.events.length - MAX_EVENTS} more</small>}
              {!d.events.length && <i>Nothing planned</i>}
            </div>
          ))}
        </div>
      </section>

      <section className="ch-card ch-meals" aria-label="Meals">
        <div className="hd"><UtensilsCrossed size={30} /><h2>Meals</h2>{failed && <em>Can’t reach the meal plan right now</em>}</div>
        <div className="row heads"><span />{SLOTS.map((s) => <span key={s.id}>{s.label}</span>)}</div>
        {days.map((d, i) => (
          <div key={d.key} className={i === 0 ? 'row today' : 'row'}>
            <b>{dayName(d.date, i, 'short')}</b>
            {SLOTS.map((s) => {
              const text = data?.meals[d.key]?.[s.id];
              const title = `${s.label} · ${dayName(d.date, i, 'long')}`;
              return (
                <button key={s.id} type="button" className={text ? 'meal' : 'meal none'} disabled={!data}
                  aria-label={`${title}: ${text || 'nothing planned, add a meal'}`} onClick={() => setMeal({ day: d.key, slot: s.id, title })}>
                  {text ? <span>{text}</span> : <Plus size={26} />}
                </button>
              );
            })}
          </div>
        ))}
      </section>

      <section className="ch-card ch-todos" aria-label="To-dos">
        <div className="hd"><ListTodo size={30} /><h2>To-dos</h2></div>
        {!loaded ? <p>{reading ? '' : 'Can’t reach the to-do lists right now'}</p> : !todos.length ? (
          <p>Nothing to do. To add one, say “Hey Penny, add buy new shoes for {child.name} to the to-do list”.</p>
        ) : (
          <div className="items">
            {todos.map((i) => {
              const due = dueLabel(i.due, now);
              return (
                <button key={`${i.list.entity}|${i.uid}`} type="button" className={done.has(i.uid) ? 'it done' : 'it'} onClick={() => complete(i.list.entity, i.uid)}>
                  <span className="bx" />
                  <span className="tx">{i.summary}{due && <small className={due === 'Overdue' ? 'late' : ''}>{due}</small>}</span>
                  <span className="whose">{i.list.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {meal && data && (
        <MealDialog title={meal.title} current={data.meals[meal.day]?.[meal.slot] || ''} ideas={mealIdeas(data.meals, meal.slot)}
          onPick={setMealTo} onClose={() => setMeal(null)} />
      )}
      {wording && data && (
        <WordsDialog child={child} words={words} onClose={() => setWording(false)}
          onSave={(w) => { setWording(false); save((d) => ({ ...d, words: w })); }} />
      )}
      {toast && <div className="ch-toast" role="status">{toast}</div>}
    </div>
  );
}

function MealDialog({ title, current, ideas, onPick, onClose }: {
  title: string; current: string; ideas: string[]; onPick: (text: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(current);
  return (
    <div className="ch-backdrop" onClick={onClose}>
      <div className="ch-box" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="top"><h2>{title}</h2><button type="button" className="x" onClick={onClose} aria-label="Close"><X size={30} /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) onPick(text); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a meal" aria-label="Meal" maxLength={80} />
          <button type="submit" className="save" disabled={!text.trim()}>Save</button>
        </form>
        <div className="ideas">
          {ideas.map((m) => <button key={m} type="button" className={m === current ? 'on' : ''} onClick={() => onPick(m)}>{m}</button>)}
          {current && <button type="button" className="danger" onClick={() => onPick('')}><Trash2 size={22} />Clear</button>}
        </div>
      </div>
    </div>
  );
}

function WordsDialog({ child, words, onSave, onClose }: {
  child: FamilyMember; words: string[]; onSave: (words: string[]) => void; onClose: () => void;
}) {
  const [text, setText] = useState(words.join(', '));
  return (
    <div className="ch-backdrop" onClick={onClose}>
      <div className="ch-box" role="dialog" aria-label="What to show" onClick={(e) => e.stopPropagation()}>
        <div className="top"><h2>What to show</h2><button type="button" className="x" onClick={onClose} aria-label="Close"><X size={30} /></button></div>
        <p>Calendar events and to-dos with {child.name}, nanny, babysitter, daycare or preschool in the title are found by themselves. Add other words to look for, such as the sitter’s first name, with commas between them.</p>
        <form onSubmit={(e) => { e.preventDefault(); onSave([...new Set(text.split(',').map((w) => w.trim()).filter(Boolean))]); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Words, with commas" aria-label="Words" maxLength={200} />
          <button type="submit" className="save">Save</button>
        </form>
      </div>
    </div>
  );
}
