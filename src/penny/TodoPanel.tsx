/**
 * Penny fork: the bottom of the home screen. One big to-do list for the whole family, each
 * item with the face of the person it belongs to (which list it is on), and beside it the
 * note stuck to the dashboard with groceries under it.
 */
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, Pin, StickyNote } from 'lucide-react';
import type { FamilyMember } from '../types/family';
import type { PennyConfig, PennyTaskList } from './config';
import type { Hass } from './useParentHass';
import { dueLabel, groupTodos, mergeTodos, useTodoLists, type SharedTodo } from './todos';
import { useNotes } from './useNotes';
import { playDelight } from './delight';

const GROCERY = 'todo.shopping_list';
const FILTER_MS = 2 * 60 * 1000;
const PICK_MS = 30 * 1000;

export function BottomBoard({ hass, cfg, member, face, tint, onOpenTodos, onOpenGrocery, onNotes }: {
  hass: Hass; cfg: PennyConfig; member: (n?: string) => FamilyMember | undefined;
  face: (list: PennyTaskList) => ReactNode; tint: (color: string | undefined, a: number) => string;
  onOpenTodos?: () => void; onOpenGrocery: () => void; onNotes?: () => void;
}) {
  const { items, done, complete, move } = useTodoLists(hass, cfg.tasks);
  const { pinned, ready: notesReady } = useNotes(hass);
  const [only, setOnly] = useState<string | null>(null);
  const [giving, setGiving] = useState<SharedTodo | null>(null); // whose is it? open for this to-do

  useEffect(() => {
    if (!giving) return undefined;
    const id = window.setTimeout(() => setGiving(null), PICK_MS);
    return () => window.clearTimeout(id);
  }, [giving]);

  // Show everyone again after a while, so nobody walks up to a filtered list.
  useEffect(() => {
    if (!only) return undefined;
    const id = window.setTimeout(() => setOnly(null), FILTER_MS);
    return () => window.clearTimeout(id);
  }, [only]);

  const people = cfg.tasks.filter((t) => t.entity !== GROCERY);
  const groceryList = cfg.tasks.find((t) => t.entity === GROCERY);
  const loaded = people.some((t) => items[t.entity] !== undefined);
  const todos = mergeTodos(only ? people.filter((t) => t.entity === only) : people, items);
  const grocery = groceryList ? items[GROCERY] : null;
  const now = new Date();
  // The last one of the day: Penny jumps for it.
  const finish = (i: SharedTodo) => {
    if (!done.has(i.uid) && todos.every((t) => t.uid === i.uid || done.has(t.uid))) window.setTimeout(() => playDelight('leap'), 350);
    void complete(i.list.entity, i.uid);
  };
  const who = (t: PennyTaskList) => {
    const color = member(t.member)?.color || '#64748b';
    return <i className="who" style={{ background: tint(color, 0.25), borderColor: color }}>{face(t)}</i>;
  };

  return (
    <div className="ph-board">
      <div className="ph-card ph-todo">
        <div className="hd">
          <button type="button" className="ttl" onClick={onOpenTodos} aria-label="Open all to-dos">To-dos<ChevronRight size={28} /></button>
          <div className="people">
            {people.map((t) => {
              const n = (items[t.entity] || []).length;
              return (
                <button key={t.entity} type="button" className={`pp ${only === t.entity ? 'on' : ''} ${only && only !== t.entity ? 'dim' : ''}`}
                  aria-pressed={only === t.entity} aria-label={`${t.title}: ${n} to-dos`} onClick={() => setOnly(only === t.entity ? null : t.entity)}>
                  {who(t)}<span>{t.title}</span>{n > 0 && <em>{n}</em>}
                </button>
              );
            })}
          </div>
        </div>
        {!loaded ? null : !todos.length ? (
          <div className="none">
            <b>{only ? `Nothing for ${people.find((t) => t.entity === only)?.title}` : 'All done'} ✨</b>
            <span>Say “Hey Penny, add call the dentist to Steph’s list”</span>
          </div>
        ) : (
          <div className={`items ${todos.length > 2 ? 'two' : ''}`}>
            {groupTodos(todos, now).map((g) => (
              <Fragment key={g.title}>
                <h3>{g.title}</h3>
                {g.items.map((i) => {
                  const label = dueLabel(i.due, now);
                  const due = label === 'Today' ? null : label;
                  return (
                    <div key={`${i.list.entity}|${i.uid}`} className={`it ${done.has(i.uid) ? 'done' : ''}`}>
                      <button type="button" className="do" onClick={() => finish(i)}>
                        <span className="bx" />
                        <span className="tx">{i.summary}{due && <small className={due === 'Overdue' ? 'late' : ''}>{due}</small>}</span>
                      </button>
                      <button type="button" className="whose" disabled={done.has(i.uid)} aria-label={`${i.list.title}’s. Give it to someone else`} onClick={() => setGiving(i)}>
                        {who(i.list)}
                      </button>
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
        )}
      </div>

      {giving && (
        <div className="ph-give" onClick={() => setGiving(null)}>
          <div className="box" role="dialog" aria-label="Whose is it?" onClick={(e) => e.stopPropagation()}>
            <h2>Whose is it?</h2>
            <p>{giving.summary}</p>
            <div className="opts">
              {people.map((t) => (
                <button key={t.entity} type="button" className={t.entity === giving.list.entity ? 'on' : ''} aria-pressed={t.entity === giving.list.entity}
                  onClick={() => { void move(giving, giving.list.entity, t.entity); setGiving(null); }}>
                  {who(t)}<span>{t.title}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className={`side ${grocery?.length ? '' : 'roomy'}`}>
        {pinned ? (
          <button type="button" className="ph-note" onClick={onNotes} aria-label={`Note: ${pinned.title}`}>
            <Pin size={20} /><b>{pinned.title}</b>{pinned.text && <p>{pinned.text}</p>}
          </button>
        ) : notesReady && onNotes && (
          <button type="button" className="ph-note-add" onClick={onNotes}><StickyNote size={22} />Stick a note here</button>
        )}
        {groceryList && (
          <div className={`ph-card ph-list ${grocery?.length ? '' : 'bare'}`}>
            <button type="button" className="hd" onClick={onOpenGrocery}>
              <div className="dot" style={{ background: 'rgba(148,163,184,.2)' }}>{groceryList.emoji}</div>
              <div className="t">{groceryList.title}</div>
              <div className="c">{grocery === null ? 'List not found' : grocery === undefined ? '' : grocery.length || 'Nothing to buy'}</div>
            </button>
            {!!grocery?.length && (
              <div className="scroll">
                {grocery.map((i) => (
                  <button key={i.uid} type="button" className={`item ${done.has(i.uid) ? 'done' : ''}`} onClick={() => complete(GROCERY, i.uid)}>
                    <div className="bx" /><span>{i.summary}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
