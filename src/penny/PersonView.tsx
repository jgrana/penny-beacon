/**
 * Penny fork: a parent's own page, opened with their face at the top right of the dashboard: today and the next days from their
 * own and the family's calendar, their to-dos and reminders, and the cards they picked. Nothing here is private: it is on the wall.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Baby, Bell, CalendarDays, Check, ChevronRight, Dog, MapPin, Rocket, ShoppingCart, SlidersHorizontal, Utensils, X } from 'lucide-react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { PENNY_DEFAULTS } from './config';
import { avatarPhoto, careDays, childrenOf, isCare, SLOTS, useChildData } from './child';
import { dinnerDays, type DinnerDay } from './DinnerStrip';
import type { PlanEntry } from './PennyMealsView';
import { dayKeyOf, getJson } from './RecipesView';
import { Face, personPhoto, useForecasts, WxIcon } from './PennyHome';
import { CARDS, clock, greeting, nextPlan, petsOf, planDays, remindersFor, sharedCalendars, until, useCards, type CardId, type Plan, type Reminder } from './person';
import { TodoScreen } from './TodoScreen';
import { dueLabel } from './todos';
import { CHANGES_SENSOR, DEPLOY_SENSOR, type Pulls } from './useResearch';
import type { Hass } from './useParentHass';
import './person.css';

const REMINDERS = 'todo.reminders';
const PEOPLE = PENNY_DEFAULTS.people.map((p) => p.name);

interface Opens { onOpenChild: (id: string) => void; onOpenMeals: () => void; onOpenGrocery: () => void; onOpenWhatsNew: () => void }

export function PersonView({ hass, me, members, events, onPerson, onEventClick, ...opens }: {
  hass: Hass; me: FamilyMember; members: FamilyMember[]; events: CalendarEvent[]; onPerson: (id: string) => void; onEventClick?: (e: CalendarEvent) => void;
} & Opens) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);
  const { cards, save } = useCards(me.id);
  const [picking, setPicking] = useState(false);
  const shared = useMemo(() => sharedCalendars(members, PEOPLE), [members]);
  const days = useMemo(() => planDays(events, me, shared, PENNY_DEFAULTS.busy_calendars, now), [events, me, shared, now]);
  const next = nextPlan(days);
  const st = (id?: string) => (id ? hass.states[id] : undefined);
  const face = (m: FamilyMember) => <Face photo={personPhoto(PENNY_DEFAULTS, st, m.name) || avatarPhoto(m)} fallback={avatarPhoto(m) ? m.name[0] : m.avatar || m.name[0]} />;
  const others = members.filter((m) => PEOPLE.includes(m.name));
  const wx = st(PENNY_DEFAULTS.weather);
  const { daily } = useForecasts(hass, PENNY_DEFAULTS.weather);
  const list = PENNY_DEFAULTS.tasks.find((t) => t.member === me.name);

  const row = (p: Plan) => {
    const body = (
      <>
        <span className="tm">{p.time}</span>
        <span className="tx"><b>{p.title}</b>{p.place && <small><MapPin size={17} />{p.place.split(',')[0]}</small>}</span>
        {p.state === 'now' && <em>Now</em>}
      </>
    );
    const cls = `pl ${p.kind} ${p.state}`;
    return p.src && onEventClick
      ? <button key={p.key} type="button" className={cls} onClick={() => onEventClick(p.src!)}>{body}</button>
      : <div key={p.key} className={cls}>{body}</div>;
  };

  return (
    <div className="pv-view" style={{ ['--me' as string]: me.color }}>
      <header className="pv-head">
        <div className="av">{face(me)}</div>
        <div className="hi">
          <h1>{greeting(now)}, {me.name}</h1>
          <p>{next ? <><b>{next.title}</b> {until(next.start, now)}</> : 'Nothing else planned this week'}</p>
        </div>
        {wx && <div className="wx"><WxIcon cond={wx.state} size={50} /><div><b>{Math.round(Number(wx.attributes.temperature))}°</b>{daily[0]?.templow != null && <span>{Math.round(daily[0].temperature)}° / {Math.round(daily[0].templow)}°</span>}</div></div>}
      </header>
      <nav className="pv-bar" aria-label="Whose page">
        {others.map((m) => (
          <button key={m.id} type="button" className={m.id === me.id ? 'on' : ''} aria-pressed={m.id === me.id} onClick={() => onPerson(m.id)}>
            <i style={{ borderColor: m.color }} aria-hidden>{face(m)}</i>{m.name}
          </button>
        ))}
        <button type="button" className="pick" onClick={() => setPicking(true)} disabled={!cards}><SlidersHorizontal size={24} />What to show</button>
      </nav>

      <div className="pv-grid">
        <section className="pv-card pv-today" aria-label="Today">
          <h2><CalendarDays size={28} />Today<small>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</small></h2>
          <div className="sc">{days[0].plans.length ? days[0].plans.map(row) : <p className="no">Nothing on the calendar today</p>}</div>
        </section>

        <section className="pv-card pv-next" aria-label="Next days">
          <h2>Next days</h2>
          <div className="sc">
            {days.slice(1).map((d, i) => {
              const plans = d.plans.filter((p) => p.kind !== 'work');
              return (
                <div key={d.key} className="dy">
                  <h3>{i === 0 ? 'Tomorrow' : d.date.toLocaleDateString('en-US', { weekday: 'long' })}<small>{d.date.getDate()}</small>{d.work && <em>{d.work}</em>}</h3>
                  {plans.map(row)}
                  {!plans.length && <p className="no">Free</p>}
                </div>
              );
            })}
          </div>
        </section>

        {list && (
          <section className="pv-card pv-todos" aria-label="To-dos"><TodoScreen key={me.id} hass={hass} members={members} person={me.name} /></section>
        )}

        <div className="pv-side">
          <Reminders hass={hass} me={me} now={now} />
          {cards?.includes('kids') && childrenOf(members).map((c) => <KidCard key={c.id} child={c} events={events} now={now} face={face(c)} onOpen={() => opens.onOpenChild(c.id)} />)}
          {cards?.includes('dog') && petsOf(members).map((p) => {
            const walks = careDays(events.filter((e) => e.calendarId === p.calendar_entity), now, 1)[0].events;
            return <Mini key={p.id} icon={<Dog size={28} />} title={p.name}>{walks.length ? walks.map((w) => <Line key={w.id} a={w.title} b={w.time} />) : <p className="no">No walk today</p>}</Mini>;
          })}
          {cards?.includes('dinner') && <DinnerCard now={now} onOpen={opens.onOpenMeals} />}
          {cards?.includes('grocery') && <GroceryCard n={Number(st('todo.shopping_list')?.state)} onOpen={opens.onOpenGrocery} />}
          {cards?.includes('changes') && <ChangesCard hass={hass} onOpen={opens.onOpenWhatsNew} />}
        </div>
      </div>

      {picking && cards && <CardPicker name={me.name} cards={cards} onClose={() => setPicking(false)} onSave={save} />}
    </div>
  );
}

const Line = ({ a, b, late }: { a: string; b?: string | null; late?: boolean }) => <div className={`ln ${late ? 'late' : ''}`}><b>{a}</b>{b && <span>{b}</span>}</div>;

function Mini({ icon, title, onOpen, children }: { icon: ReactNode; title: string; onOpen?: () => void; children: ReactNode }) {
  const inner = <><h2>{icon}{title}{onOpen && <ChevronRight size={26} className="go" />}</h2>{children}</>;
  return onOpen ? <button type="button" className="pv-card pv-mini" aria-label={`Open ${title}`} onClick={onOpen}>{inner}</button> : <section className="pv-card pv-mini" aria-label={title}>{inner}</section>;
}

function Reminders({ hass, me, now }: { hass: Hass; me: FamilyMember; now: Date }) {
  const [items, setItems] = useState<Reminder[] | null>(null);
  const s = hass.states[REMINDERS];
  const sig = s ? `${s.state}${s.last_updated}` : '';
  useEffect(() => {
    if (!sig) return;
    hass.callWS<{ items: Reminder[] }>({ type: 'todo/item/list', entity_id: REMINDERS }).then((r) => setItems(r.items || [])).catch((e) => console.warn('Penny: reminders', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, hass.callWS]);
  if (!sig) return null;
  const mine = remindersFor(items || [], me.name);
  return (
    <Mini icon={<Bell size={28} />} title="Reminders">
      {mine.slice(0, 5).map((r) => {
        const day = dueLabel(r.due, now);
        return <Line key={r.uid} a={r.summary} b={day && [day, r.due!.length > 10 && clock(new Date(r.due!))].filter(Boolean).join(', ')} late={day === 'Overdue'} />;
      })}
      {mine.length > 5 && <p className="no">and {mine.length - 5} more</p>}
      {items && !mine.length && <p className="no">None. Say “Hey Penny, remind me to call the dentist at 3”</p>}
    </Mini>
  );
}

function KidCard({ child, events, now, face, onOpen }: { child: FamilyMember; events: CalendarEvent[]; now: Date; face: ReactNode; onOpen: () => void }) {
  const { data } = useChildData(child.id);
  const today = careDays(events.filter((e) => isCare(e, child, data?.words)), now, 1)[0];
  const meals = SLOTS.flatMap((s) => { const m = data?.meals[today.key]?.[s.id]; return m ? [{ label: s.label, m }] : []; });
  return (
    <Mini icon={<i className="kid">{face || <Baby size={28} />}</i>} title={child.name} onOpen={onOpen}>
      {today.events.map((e) => <Line key={e.id} a={e.title} b={e.time} />)}
      {meals.map((m) => <Line key={m.label} a={m.m} b={m.label} />)}
      {!today.events.length && !meals.length && <p className="no">Nothing planned today</p>}
    </Mini>
  );
}

function DinnerCard({ now, onOpen }: { now: Date; onOpen: () => void }) {
  const [days, setDays] = useState<DinnerDay[] | null>(null);
  const today = dayKeyOf(now);
  useEffect(() => {
    let gone = false;
    const load = () => {
      const d = new Date();
      getJson<{ entries: PlanEntry[] }>(`/api/penny/meal-plan?start=${dayKeyOf(d)}&end=${dayKeyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))}`)
        .then((b) => { if (!gone) setDays(dinnerDays(b.entries, d, 2)); }).catch((e) => console.warn('Penny: dinner', e));
    };
    load();
    const id = window.setInterval(load, 60000);
    return () => { gone = true; window.clearInterval(id); };
  }, [today]);
  return (
    <Mini icon={<Utensils size={28} />} title="Dinner" onOpen={onOpen}>
      {days?.map((d, i) => <Line key={d.key} a={d.main ? d.main.recipe?.name || d.main.title || d.main.text : 'Not planned yet'} b={i ? 'Tomorrow' : 'Tonight'} />)}
    </Mini>
  );
}

const GroceryCard = ({ n, onOpen }: { n: number; onOpen: () => void }) => (
  <Mini icon={<ShoppingCart size={28} />} title="Groceries" onOpen={onOpen}>
    <p className="no">{!Number.isFinite(n) ? 'Can’t reach the list right now' : n ? `${n} thing${n === 1 ? '' : 's'} to buy` : 'Nothing to buy'}</p>
  </Mini>
);

function ChangesCard({ hass, onOpen }: { hass: Hass; onOpen: () => void }) {
  const [pulls, setPulls] = useState<Pulls['pulls'] | null>(null);
  const sig = `${hass.states[DEPLOY_SENSOR]?.last_updated} ${hass.states[CHANGES_SENSOR]?.last_updated}`;
  useEffect(() => {
    hass.callWS<Pulls>({ type: 'view_assist/penny_deploy', action: 'list' }).then((d) => setPulls(d.pulls || [])).catch((e) => console.warn('Penny: changes', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, hass.callWS]);
  return (
    <Mini icon={<Rocket size={28} />} title="Changes to Penny" onOpen={onOpen}>
      {pulls?.slice(0, 3).map((p) => <Line key={p.url} a={p.title} b={p.checks === 'running' ? 'Being tested' : p.checks === 'failed' ? 'Needs a fix' : 'Ready'} />)}
      {pulls && pulls.length > 3 && <p className="no">and {pulls.length - 3} more</p>}
      {pulls && !pulls.length && <p className="no">Nothing waits for a yes</p>}
    </Mini>
  );
}

function CardPicker({ name, cards, onSave, onClose }: { name: string; cards: CardId[]; onSave: (c: CardId[]) => Promise<void>; onClose: () => void }) {
  const [failed, setFailed] = useState(false);
  const [on, setOn] = useState(cards);
  const flip = (id: CardId) => {
    const before = on;
    const next = CARDS.map((c) => c.id).filter((c) => (c === id ? !on.includes(c) : on.includes(c)));
    setOn(next);
    setFailed(false);
    onSave(next).catch((e) => { console.warn('Penny: cards', e); setOn(before); setFailed(true); });
  };
  return (
    <div className="pv-back" onClick={onClose}>
      <div className="pv-box" role="dialog" aria-label="What to show" onClick={(e) => e.stopPropagation()}>
        <div className="top"><h2>On {name}’s page</h2><button type="button" className="x" aria-label="Close" onClick={onClose}><X size={30} /></button></div>
        <p>The calendar, to-dos and reminders are always there.</p>
        {CARDS.map((c) => (
          <button key={c.id} type="button" className={`op ${on.includes(c.id) ? 'on' : ''}`} role="switch" aria-checked={on.includes(c.id)} onClick={() => flip(c.id)}>
            <i>{on.includes(c.id) && <Check size={28} />}</i><span><b>{c.label}</b><small>{c.hint}</small></span>
          </button>
        ))}
        {failed && <p className="bad" role="alert">Couldn’t save that. Try again.</p>}
      </div>
    </div>
  );
}
