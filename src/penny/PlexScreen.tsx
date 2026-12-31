/**
 * Penny fork: Plex on the wall. Browse the family's films and series, keep favorites, and play on the living room TV.
 * Home Assistant does the work (view_assist.penny_plex, penny-view-assist penny/plex.py): it knows the Plex server,
 * turns the TV on and starts the film there. sensor.penny_plex says how far that is.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clapperboard, Heart, LoaderCircle, Pause, Play, RotateCcw, RotateCw, Search, Square, Star, Tv, TriangleAlert, X } from 'lucide-react';
import { NotOnPlex, Requests } from './PlexRequests';
import { ask } from './useResearch';
import { cardLine, episodeLine, playLabel, type PlexItem } from './plex';
import type { Hass } from './useParentHass';
import './notes.css';
import './plex.css';

const SENSOR = 'sensor.penny_plex';
type TvControl = 'pause' | 'resume' | 'stop' | 'back' | 'forward';
type Tab = 'home' | 'movies' | 'shows' | 'favorites' | 'requests';
const TABS: { id: Tab; label: string }[] = [{ id: 'home', label: 'For you' }, { id: 'movies', label: 'Movies' }, { id: 'shows', label: 'TV shows' }, { id: 'favorites', label: 'Favorites' }, { id: 'requests', label: 'Requests' }];
const SORTS = [{ id: 'title', label: 'A to Z' }, { id: 'added', label: 'New here' }, { id: 'year', label: 'Year' }, { id: 'score', label: 'Best rated' }];
interface Home { continue: PlexItem[]; movies: PlexItem[]; shows: PlexItem[]; favorites: PlexItem[]; counts: { movies: number; shows: number } }
const PAGE = 48;

export function PlexScreen({ hass, open, onOpened }: { hass: Hass | null; open?: string | null; onOpened?: () => void }) {
  const [tab, setTab] = useState<Tab>('home');
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PlexItem[] | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [hearts, setHearts] = useState<Record<string, boolean>>({});
  const ready = !!hass?.states[SENSOR];
  const hassRef = useRef(hass);
  hassRef.current = hass;
  const call = useCallback(<T,>(data: Record<string, unknown>) => ask<T>(hassRef.current!, 'penny_plex', data), []);

  const load = useCallback(() => {
    call<Home>({ action: 'home' }).then((h) => { setHome(h); setHearts({}); setError(''); }).catch((e) => setError((e as Error).message || 'Plex didn’t answer.'));
  }, [call]);
  const state = hass?.states[SENSOR]?.state;
  useEffect(() => { if (ready) load(); }, [ready, load, state === 'idle']); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) { setShown(open); onOpened?.(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !ready) { setFound(null); return undefined; }
    let gone = false;
    const id = window.setTimeout(() => {
      call<{ items: PlexItem[] }>({ action: 'search', query: q }).then((r) => { if (!gone) setFound(r.items); }).catch(() => { if (!gone) setFound([]); });
    }, 300);
    return () => { gone = true; window.clearTimeout(id); };
  }, [query, ready, call]);

  const play = (id: string, fromStart = false) => call<{ say?: string }>({ action: 'play', id, from_start: fromStart }).catch((e) => setError((e as Error).message));
  const heart = (item: PlexItem, on: boolean) => {
    setHearts((h) => ({ ...h, [item.id]: on }));
    call({ action: 'favorite', id: item.id, on }).then(load).catch(() => setHearts((h) => ({ ...h, [item.id]: !on })));
  };
  const loved = (i: PlexItem) => hearts[i.id] ?? !!i.favorite;
  const favorites = (home?.favorites || []).filter((i) => hearts[i.id] !== false);

  return (
    <div className="nt-view px-view">
      <div className="nt-head">
        <div className="nt-title"><h1>Plex</h1><span>{home ? `${home.counts.movies} movies and ${home.counts.shows} series, played on the living room TV` : 'Movies and series, played on the living room TV'}</span></div>
      </div>
      <div className="px-bar">
        <label className="px-search"><Search size={26} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a movie or series" aria-label="Find a movie or series" maxLength={80} />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear"><X size={26} /></button>}</label>
        <div className="px-tabs" role="tablist">
          {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={!query && tab === t.id} className={!query && tab === t.id ? 'on' : ''} onClick={() => { setQuery(''); setTab(t.id); }}>{t.label}</button>)}
        </div>
      </div>
      {!ready && <div className="nt-empty"><Clapperboard size={48} /><b>Plex isn’t available</b><span>Penny’s part in Home Assistant isn’t installed or still starting.</span></div>}
      {ready && error && !home && <div className="nt-empty"><TriangleAlert size={48} /><b>{error}</b><button type="button" className="px-again" onClick={() => { setError(''); load(); }}>Try again</button></div>}
      {ready && !error && !home && <div className="nt-empty"><LoaderCircle className="spin" size={48} /><span>Looking at what’s there…</span></div>}
      {home && (query.trim().length > 1 ? (
        <div className="nt-scroll" key="search">{!found ? <div className="nt-empty"><LoaderCircle className="spin" size={40} /></div>
          : found.length ? <Grid items={found} loved={loved} onOpen={setShown} /> : <p className="px-none">Nothing called “{query.trim()}” on your Plex.</p>}
          {found && <NotOnPlex hass={hass} query={query.trim()} />}</div>
      ) : tab === 'home' ? (
        <div className="nt-scroll" key="home">
          {!!home.continue.length && <><h3>Keep watching</h3><div className="px-row wide">{home.continue.map((i) => (
            <button key={i.id} type="button" className="px-wide" onClick={() => setShown(i.type === 'episode' && i.show_id ? i.show_id : i.id)}>
              <span className="pic"><Pic src={i.still || i.poster} />{!!i.progress && <em style={{ transform: `scaleX(${i.progress})` }} />}</span>
              <b>{i.type === 'episode' ? i.show : i.title}</b><small>{cardLine(i)}</small>
            </button>))}</div></>}
          {!!favorites.length && <Strip title="Favorites" items={favorites} loved={loved} onOpen={setShown} />}
          <Strip title="New movies" items={home.movies} loved={loved} onOpen={setShown} />
          <Strip title="New in TV shows" items={home.shows} loved={loved} onOpen={setShown} />
        </div>
      ) : tab === 'requests' ? <Requests hass={hass} /> : tab === 'favorites' ? (
        <div className="nt-scroll" key="fav">{favorites.length ? <Grid items={favorites} loved={loved} onOpen={setShown} />
          : <div className="nt-empty"><Heart size={48} /><b>No favorites yet</b><span>Open a movie or series and tap the heart. The whole family shares them.</span></div>}</div>
      ) : <Library key={tab} kind={tab} call={call} loved={loved} onOpen={setShown} />)}
      <OnTv hass={hass} onControl={(d) => call({ action: 'control', do: d }).catch((e) => setError((e as Error).message))} />
      {shown && <Detail id={shown} call={call} loved={loved} onHeart={heart} onPlay={play} onClose={() => setShown(null)} />}
    </div>
  );
}

type Call = <T>(data: Record<string, unknown>) => Promise<T>;

function Pic({ src, className }: { src?: string; className?: string }) {
  const [bad, setBad] = useState(false);
  return src && !bad ? <img className={className} src={src} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} /> : <span className="none"><Clapperboard size={42} /></span>;
}

function Poster({ item, loved, onOpen }: { item: PlexItem; loved: boolean; onOpen: (id: string) => void }) {
  return (
    <button type="button" className="px-poster" onClick={() => onOpen(item.id)}>
      <span className="pic"><Pic src={item.poster} />{item.seen && <i className="seen" aria-label="Watched"><Check size={18} strokeWidth={3} /></i>}{loved && <i className="fav" aria-label="Favorite"><Heart size={18} fill="currentColor" /></i>}
        {!!item.progress && <em style={{ transform: `scaleX(${item.progress})` }} />}</span>
      <b>{item.title}</b><small>{cardLine(item)}</small>
    </button>
  );
}

interface Tiles { items: PlexItem[]; loved: (i: PlexItem) => boolean; onOpen: (id: string) => void }
function Strip({ title, items, loved, onOpen }: Tiles & { title: string }) {
  if (!items.length) return null;
  return <><h3>{title}</h3><div className="px-row">{items.map((i) => <Poster key={i.id} item={i} loved={loved(i)} onOpen={onOpen} />)}</div></>;
}

/** Shows a page at a time, more when the end comes near: a hundred posters at once are a lot for the wall. */
function Grid({ items, loved, onOpen }: Tiles) {
  const [n, setN] = useState(PAGE);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { setN(PAGE); }, [items]);
  useEffect(() => {
    if (!end.current || n >= items.length || typeof IntersectionObserver === 'undefined') return undefined;
    const o = new IntersectionObserver((e) => { if (e[0].isIntersecting) setN((x) => x + PAGE); }, { rootMargin: '600px' });
    o.observe(end.current);
    return () => o.disconnect();
  }, [n, items]);
  return <div className="px-grid">{items.slice(0, n).map((i) => <Poster key={i.id} item={i} loved={loved(i)} onOpen={onOpen} />)}<div ref={end} /></div>;
}

function Library({ kind, call, loved, onOpen }: { kind: 'movies' | 'shows'; call: Call; loved: (i: PlexItem) => boolean; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState('title');
  const [genre, setGenre] = useState('');
  const [unseen, setUnseen] = useState(false);
  const [data, setData] = useState<{ items: PlexItem[]; genres: string[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    call<{ items: PlexItem[]; genres: string[] }>({ action: 'list', library: kind, sort, unseen, ...(genre ? { genre } : {}) })
      .then((d) => { if (!gone) { setData(d); setError(''); } }).catch((e) => { if (!gone) setError((e as Error).message || 'Plex didn’t answer.'); });
    return () => { gone = true; };
  }, [call, kind, sort, genre, unseen]);
  return (
    <>
      <div className="px-filters">
        {SORTS.map((s) => <button key={s.id} type="button" className={sort === s.id ? 'on' : ''} onClick={() => setSort(s.id)}>{s.label}</button>)}
        <button type="button" className={`gap ${unseen ? 'on' : ''}`} aria-pressed={unseen} onClick={() => setUnseen((u) => !u)}>{unseen && <Check size={20} />}Not seen yet</button>
      </div>
      {!!data?.genres.length && <div className="px-filters genres">{['', ...data.genres].map((g) => <button key={g} type="button" className={genre === g ? 'on' : ''} onClick={() => setGenre(g)}>{g || 'Everything'}</button>)}</div>}
      <div className="nt-scroll" key={`${sort}${genre}${unseen}`}>
        {error ? <div className="nt-empty"><b>{error}</b></div> : !data ? <div className="nt-empty"><LoaderCircle className="spin" size={40} /></div>
          : data.items.length ? <Grid items={data.items} loved={loved} onOpen={onOpen} /> : <div className="nt-empty"><b>Nothing here</b><span>Try another kind, or show what you have already seen.</span></div>}
      </div>
    </>
  );
}

function Detail({ id, call, loved, onHeart, onPlay, onClose }: {
  id: string; call: Call; loved: (i: PlexItem) => boolean; onHeart: (i: PlexItem, on: boolean) => void; onPlay: (id: string, fromStart?: boolean) => void; onClose: () => void;
}) {
  const [item, setItem] = useState<PlexItem | null>(null);
  const [error, setError] = useState('');
  const [season, setSeason] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    setItem(null); setError(''); setSeason(null);
    call<PlexItem>({ action: 'item', id }).then((i) => { if (!gone) { setItem(i); setSeason(i.next?.season ?? i.seasons?.[0]?.season ?? null); } }).catch((e) => { if (!gone) setError((e as Error).message || 'Plex didn’t answer.'); });
    return () => { gone = true; };
  }, [call, id]);
  const episodes = useMemo(() => item?.seasons?.find((s) => s.season === season)?.episodes || [], [item, season]);
  const next = item?.type === 'show' ? item.next : item;
  const start = (which: string, fromStart = false) => { onPlay(which, fromStart); onClose(); };
  return (
    <div className="px-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="px-sheet" role="dialog" aria-label={item?.title || 'Plex'}>
        {item?.art && <Pic className="art" src={item.art} />}
        <button type="button" className="px-close" onClick={onClose} aria-label="Close"><X size={32} /></button>
        <div className="px-body">
          {!item && <div className="nt-empty">{error ? <b>{error}</b> : <LoaderCircle className="spin" size={44} />}</div>}
          {item && (
            <>
              <div className="px-top">
                <span className="pic"><Pic src={item.poster} /></span>
                <div>
                  <h2>{item.title}</h2>
                  <p className="facts">{item.year && <span>{item.year}</span>}{item.type === 'show' ? <span>{item.seasons?.length} season{item.seasons?.length === 1 ? '' : 's'}</span> : item.minutes && <span>{item.minutes} min</span>}
                    {item.rated && <span className="rated">{item.rated}</span>}{!!item.score && <span><Star size={18} fill="currentColor" />{item.score}</span>}</p>
                  {!!item.genres?.length && <p className="dim">{item.genres.join(', ')}</p>}
                  <div className="acts">
                    {next && <button type="button" className="go" onClick={() => start(next.id)}><Play size={28} fill="currentColor" />{playLabel(item)}</button>}
                    <button type="button" className={`ht ${loved(item) ? 'on' : ''}`} aria-pressed={loved(item)} aria-label="Favorite" onClick={() => { const on = !loved(item); setItem({ ...item, favorite: on }); onHeart(item, on); }}><Heart size={32} fill={loved(item) ? 'currentColor' : 'none'} /></button>
                    {!!next?.progress && <button type="button" className="plain" onClick={() => start(next.id, true)}><RotateCcw size={22} />From the start</button>}
                  </div>
                </div>
              </div>
              {next?.tv_note && <p className="px-note"><TriangleAlert size={24} />{next.tv_note}</p>}
              {item.summary && <p className="sum">{item.summary}</p>}
              {!!item.cast?.length && <p className="dim cast">With {item.cast.join(', ')}</p>}
              {!!item.seasons?.length && (
                <>
                  {item.seasons.length > 1 && <div className="px-filters">{item.seasons.map((s) => <button key={s.season} type="button" className={s.season === season ? 'on' : ''} onClick={() => setSeason(s.season)}>{s.name}</button>)}</div>}
                  {episodes.map((e) => (
                    <button key={e.id} type="button" className={`px-ep ${e.id === item.next?.id ? 'next' : ''}`} onClick={() => start(e.id)}>
                      <span className="pic"><Pic src={e.still} /><i className="pl"><Play size={24} fill="currentColor" /></i>{!!e.progress && <em style={{ transform: `scaleX(${e.progress})` }} />}</span>
                      <span className="tx"><b>{e.episode}. {e.title}{e.seen && <Check size={22} strokeWidth={3} aria-label="Watched" />}</b><small>{episodeLine(e)}{e.tv_note && <em>May not play on the TV</em>}</small>{e.summary && <span>{e.summary}</span>}</span>
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** At the bottom: turning on, playing (with its controls), or why it didn't work. */
function OnTv({ hass, onControl }: { hass: Hass | null; onControl: (d: TvControl) => void }) {
  const s = hass?.states[SENSOR];
  const [hidden, setHidden] = useState('');
  if (!s) return null;
  const a = s.attributes;
  if (['waking', 'starting'].includes(s.state)) return <div className="px-tv"><LoaderCircle className="spin" size={34} /><div><b>{a.title}</b><span>{a.message}…</span></div></div>;
  if (s.state === 'failed' && hidden !== s.last_changed) {
    return <div className="px-tv bad"><TriangleAlert size={34} /><div><b>{a.title}</b><span className="why">{a.message}</span></div><button type="button" onClick={() => setHidden(s.last_changed)} aria-label="Close"><X size={30} /></button></div>;
  }
  if (!['playing', 'paused'].includes(s.state)) return null;
  const paused = s.state === 'paused';
  return (
    <div className="px-tv on"><Tv size={34} /><div><b>{a.title}</b><span>{paused ? 'Paused' : 'Playing'} on the living room TV{a.duration ? ` · ${Math.max(0, Math.round((a.duration - (a.position || 0)) / 60))} min left` : ''}</span>
      {!!a.duration && <i className="bar"><em style={{ transform: `scaleX(${Math.min(1, (a.position || 0) / a.duration)})` }} /></i>}</div>
      <button type="button" onClick={() => onControl('back')} aria-label="Back 30 seconds"><RotateCcw size={28} /><small>30</small></button>
      <button type="button" onClick={() => onControl(paused ? 'resume' : 'pause')} aria-label={paused ? 'Play' : 'Pause'}>{paused ? <Play size={32} fill="currentColor" /> : <Pause size={32} fill="currentColor" />}</button>
      <button type="button" onClick={() => onControl('forward')} aria-label="Forward 30 seconds"><RotateCw size={28} /><small>30</small></button>
      <button type="button" onClick={() => onControl('stop')} aria-label="Stop"><Square size={28} fill="currentColor" /></button></div>
  );
}
