/**
 * Penny fork: the To-dos screen. Everybody's to-dos in one list, grouped by when they are due; a tap on a face shows one
 * person's. Ticking can be undone, and what was finished lately is under the list. The same Home Assistant lists as on the dashboard.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ListTodo, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { FamilyMember } from '../types/family';
import { PENNY_DEFAULTS, type PennyTaskList } from './config';
import { dayFrom, dueLabel, groupTodos, mergeTodos, recentlyDone, useTodoLists, type SharedTodo } from './todos';
import { Face, personPhoto } from './PennyHome';
import { playDelight } from './delight';
import type { Hass } from './useParentHass';
import './todo-screen.css';

const LISTS = PENNY_DEFAULTS.tasks.filter((t) => t.member); // groceries have their own screen
const FAMILY = LISTS.find((l) => l.member === 'Family') || LISTS[0];
const UNDO_MS = 7000;
const DAYS = 14;

/** "Today, 3 PM": the time only when one was set. */
function when(i: SharedTodo, now: Date): string | null {
  const day = dueLabel(i.due, now);
  if (!day || i.due!.length <= 10) return day;
  const d = new Date(i.due!);
  return `${day}, ${d.toLocaleTimeString('en-US', d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' })}`;
}

/** `person`: only that person's, as a card on their own page (PersonView.tsx). */
export function TodoScreen({ hass, members, person }: { hass: Hass; members: FamilyMember[]; person?: string }) {
  const { items, finished, done, complete, reopen, add, remove, change } = useTodoLists(hass, LISTS);
  const [now, setNow] = useState(() => new Date());
  const [only, setOnly] = useState<string | null>(() => LISTS.find((l) => person && l.member === person)?.entity ?? null);
  const [sheet, setSheet] = useState<SharedTodo | 'new' | null>(null);
  const [history, setHistory] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const id = window.setTimeout(() => setToast(null), UNDO_MS);
    return () => window.clearTimeout(id);
  }, [toast]);

  const lists = only ? LISTS.filter((l) => l.entity === only) : LISTS;
  const todos = mergeTodos(lists, items);
  const groups = groupTodos(todos, now);
  const old = recentlyDone(lists, finished, now);
  const known = LISTS.some((l) => items[l.entity] !== undefined);
  const reachable = LISTS.some((l) => items[l.entity]);
  const soon = todos.filter((i) => i.due && i.due.slice(0, 10) <= dayFrom(now, 0)).length;
  const one = LISTS.find((l) => l.entity === only);

  const who = (l: PennyTaskList) => {
    const m = members.find((x) => x.name === l.member);
    const color = m?.color || '#64748b';
    return <i className="td-who" style={{ background: `${color}40`, borderColor: color }}><Face photo={personPhoto(PENNY_DEFAULTS, (id) => (id ? hass.states[id] : undefined), l.member)} fallback={m?.avatar || l.title[0]} /></i>;
  };
  const attempt = (work: Promise<unknown>) => {
    work.catch((e) => { console.warn('Penny: to-do', e); setToast({ text: 'Couldn’t save that. Try again.' }); });
  };
  const tick = (i: SharedTodo) => {
    if (done.has(i.uid)) return;
    if (todos.every((t) => t.uid === i.uid || done.has(t.uid))) window.setTimeout(() => playDelight('leap'), 350);
    complete(i.list.entity, i.uid);
    setToast({ text: `Done: ${i.summary}`, undo: () => attempt(reopen(i.list.entity, i.uid)) });
  };

  return (
    <div className="td-view">
      <header className="td-head">
        <div><h1>To-dos</h1><span>{!known ? '' : !reachable ? 'Can’t reach the to-do lists right now' : `${todos.length} open${soon ? ` · ${soon} due now` : ''}`}</span></div>
        <button type="button" className="td-new" onClick={() => setSheet('new')}><Plus size={30} />Add</button>
      </header>

      {!person && <div className="td-tabs" role="group" aria-label="Whose">
        <button type="button" className={only ? '' : 'on'} aria-pressed={!only} onClick={() => setOnly(null)}>
          <i className="td-who all"><ListTodo size={26} /></i><b>All</b><em>{mergeTodos(LISTS, items).length || ''}</em>
        </button>
        {LISTS.map((l) => (
          <button key={l.entity} type="button" className={only === l.entity ? 'on' : ''} aria-pressed={only === l.entity} onClick={() => setOnly(l.entity)}>
            {who(l)}<b>{l.title}</b><em>{items[l.entity]?.length || ''}</em>
          </button>
        ))}
      </div>}

      <div className="td-scroll">
        {reachable && !todos.length && (
          <div className="td-none"><b>{one ? `Nothing for ${one.title}` : 'All done'} ✨</b><span>Say “Hey Penny, add call the dentist to {one && one !== FAMILY ? `${one.title}’s` : 'the to-do'} list”</span></div>
        )}
        {groups.map((g) => (
          <section key={g.title} className={g.title === 'Overdue' ? 'late' : ''} aria-label={g.title}>
            <h2>{g.title}<em>{g.items.length}</em></h2>
            {g.items.map((i) => {
              const due = when(i, now);
              const plain = g.title === 'Today' || g.title === 'Tomorrow';
              const note = g.title === 'Overdue' ? new Date(`${i.due!.slice(0, 10)}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                : plain ? (due!.split(', ')[1] ?? null) : due;
              return (
                <div key={`${i.list.entity}|${i.uid}`} className={`td-it ${done.has(i.uid) ? 'done' : ''}`}>
                  <button type="button" className="do" onClick={() => tick(i)}>
                    <span className="bx" /><span className="tx">{i.summary}{i.description && <small>{i.description}</small>}</span>
                    {note && <span className="due">{note}</span>}
                  </button>
                  <button type="button" className="ed" disabled={done.has(i.uid)} aria-label={`Change “${i.summary}”, ${i.list.title}`} onClick={() => setSheet(i)}>{who(i.list)}<Pencil size={22} /></button>
                </div>
              );
            })}
          </section>
        ))}
        {old.length > 0 && (
          <section className="td-old" aria-label="Done">
            <button type="button" className="tg" aria-expanded={history} onClick={() => setHistory(!history)}><ChevronDown size={28} />Done in the last two weeks<em>{old.length}</em></button>
            {history && old.map((i) => (
              <div key={`${i.list.entity}|${i.uid}`} className="td-it done">
                <span className="do"><span className="bx" /><span className="tx">{i.summary}</span>
                  <span className="due">{new Date(i.completed!).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span></span>
                <button type="button" className="ed" aria-label={`Put “${i.summary}” back`} onClick={() => attempt(reopen(i.list.entity, i.uid))}>{who(i.list)}<RotateCcw size={22} /></button>
              </div>
            ))}
          </section>
        )}
      </div>

      {sheet && (
        <TodoSheet todo={sheet === 'new' ? null : sheet} start={one || FAMILY} now={now} who={who} onClose={() => setSheet(null)}
          onSave={(text, due, to) => { setSheet(null); attempt(sheet === 'new' ? add(to, text, due) : change(sheet, text, due, to)); }}
          onDelete={() => { if (sheet !== 'new') attempt(remove(sheet.list.entity, sheet.uid)); setSheet(null); }} />
      )}
      {toast && (
        <div className="td-toast" role="status"><span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo!(); setToast(null); }}><RotateCcw size={24} />Undo</button>}</div>
      )}
    </div>
  );
}

function TodoSheet({ todo, start, now, who, onSave, onDelete, onClose }: {
  todo: SharedTodo | null; start: PennyTaskList; now: Date; who: (l: PennyTaskList) => React.ReactNode;
  onSave: (text: string, due: string | null, to: string) => void; onDelete: () => void; onClose: () => void;
}) {
  const [text, setText] = useState(todo?.summary || '');
  const [to, setTo] = useState((todo?.list || start).entity);
  const [due, setDue] = useState<string | null>(todo?.due?.slice(0, 10) ?? null);
  const [sure, setSure] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!todo) input.current?.focus(); }, [todo]);
  const days = Array.from({ length: DAYS }, (_, n) => dayFrom(now, n));
  const other = due && !days.includes(due) ? due : null;

  return (
    <div className="td-back" onClick={onClose}>
      <form className="td-sheet" role="dialog" aria-label={todo ? 'Change to-do' : 'New to-do'} onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSave(text.trim(), due, to); }}>
        <div className="top"><h2>{todo ? 'Change to-do' : 'New to-do'}</h2><button type="button" className="x" aria-label="Close" onClick={onClose}><X size={32} /></button></div>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="What needs doing?" aria-label="To-do" maxLength={200} />
        <h3>Who</h3>
        <div className="whos">
          {LISTS.map((l) => <button key={l.entity} type="button" className={to === l.entity ? 'on' : ''} aria-pressed={to === l.entity} onClick={() => setTo(l.entity)}>{who(l)}{l.title}</button>)}
        </div>
        <h3>When</h3>
        <div className="days">
          <button type="button" className={`wide ${due ? '' : 'on'}`} aria-pressed={!due} onClick={() => setDue(null)}>Any time</button>
          {other && <button type="button" className="wide on" aria-pressed>{new Date(`${other}T12:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</button>}
          {days.map((d, n) => {
            const at = new Date(`${d}T12:00`);
            return (
              <button key={d} type="button" className={due === d ? 'on' : ''} aria-pressed={due === d} onClick={() => setDue(d)} aria-label={at.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}>
                <small>{n === 0 ? 'Today' : at.toLocaleDateString('en-US', { weekday: 'short' })}</small>{at.getDate()}
              </button>
            );
          })}
        </div>
        <footer>
          {todo && <button type="button" className="del" onClick={() => (sure ? onDelete() : setSure(true))}><Trash2 size={24} />{sure ? 'Really delete?' : 'Delete'}</button>}
          <button type="submit" className="save" disabled={!text.trim()}>{todo ? 'Save' : 'Add to-do'}</button>
        </footer>
      </form>
    </div>
  );
}
