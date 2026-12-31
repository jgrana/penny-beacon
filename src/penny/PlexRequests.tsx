/**
 * Penny fork: what isn't on Plex yet. Search the world's movies and series, ask for one, and see how far requests are.
 * Home Assistant's Seerr integration does the work, through view_assist.penny_seerr (penny-view-assist penny/seerr.py).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clapperboard, Clock, Download, LoaderCircle, Plus, TriangleAlert, X } from 'lucide-react';
import { ask } from './useResearch';
import type { Hass } from './useParentHass';

export interface Wanted {
  id: number; kind: 'movie' | 'series'; title: string; year?: number | null; about?: string; poster?: string | null;
  status: string; can_request?: boolean; asked?: string; by?: string;
}

function useSeerr(hass: Hass | null) {
  const ref = useRef(hass);
  ref.current = hass;
  return useCallback(<T,>(data: Record<string, unknown>) => ask<T>(ref.current!, 'penny_seerr', data), []);
}

const words = (e: unknown) => (e as Error).message || 'Seerr didn’t answer.';
const line = (w: Wanted) => [w.year, w.kind === 'series' ? 'Series' : 'Movie'].filter(Boolean).join(' · ');
const tone = (status: string) => (status === 'On Plex' ? 'ok' : /declined|blocked/i.test(status) ? 'no' : status ? 'way' : '');

function Card({ item, onOpen }: { item: Wanted; onOpen: (w: Wanted) => void }) {
  const [bad, setBad] = useState(false);
  const t = tone(item.status);
  return (
    <button type="button" className="px-poster" onClick={() => onOpen(item)}>
      <span className="pic">{item.poster && !bad ? <img src={item.poster} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} /> : <span className="none"><Clapperboard size={42} /></span>}
        {t && <i className={`rq ${t}`}>{t === 'ok' ? <Check size={18} strokeWidth={3} /> : t === 'no' ? <X size={18} strokeWidth={3} /> : /approval/.test(item.status) ? <Clock size={18} /> : <Download size={18} />}{item.status}</i>}</span>
      <b>{item.title}</b><small>{line(item)}</small>
    </button>
  );
}

function Sheet({ item, onAsk, onClose }: { item: Wanted; onAsk: (w: Wanted, seasons?: string) => Promise<string>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const go = (seasons?: string) => {
    if (busy) return;
    setBusy(true); setError('');
    onAsk(item, seasons).then(setDone).catch((e) => setError(words(e))).finally(() => setBusy(false));
  };
  return (
    <div className="px-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="px-sheet rq-sheet" role="dialog" aria-label={item.title}>
        <button type="button" className="px-close" onClick={onClose} aria-label="Close"><X size={32} /></button>
        <div className="px-body">
          <div className="px-top">
            <span className="pic">{item.poster ? <img src={item.poster} alt="" /> : <span className="none"><Clapperboard size={42} /></span>}</span>
            <div>
              <h2>{item.title}</h2>
              <p className="facts"><span>{line(item)}</span>{item.by && <span>Asked for by {item.by}</span>}</p>
              {item.status && !done && <p className={`rq-state ${tone(item.status)}`}>{item.status}</p>}
              {done ? <p className="rq-state ok" role="status"><Check size={26} strokeWidth={3} />{done}</p> : item.can_request && (
                <div className="acts">
                  {item.kind === 'movie' ? <button type="button" className="go" disabled={busy} onClick={() => go()}>{busy ? <LoaderCircle className="spin" size={28} /> : <Plus size={28} />}Request</button> : (
                    <>
                      <button type="button" className="go" disabled={busy} onClick={() => go('first')}>{busy ? <LoaderCircle className="spin" size={28} /> : <Plus size={28} />}Request season 1</button>
                      <button type="button" className="plain" disabled={busy} onClick={() => go('all')}>All seasons</button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          {error && <p className="px-note"><TriangleAlert size={24} />{error}</p>}
          {item.about && <p className="sum">{item.about}</p>}
        </div>
      </div>
    </div>
  );
}

/** Opens a title and asks for it. Shared by the search and the tab. */
function useSheet(hass: Hass | null, after: (w: Wanted) => void) {
  const call = useSeerr(hass);
  const [open, setOpen] = useState<Wanted | null>(null);
  const request = async (w: Wanted, seasons?: string) => {
    const r = await call<{ say: string }>({ action: 'request', id: w.id, kind: w.kind, ...(seasons ? { seasons } : {}) });
    after(w);
    return r.say;
  };
  return { call, setOpen, sheet: open && <Sheet key={`${open.kind}${open.id}`} item={open} onAsk={request} onClose={() => setOpen(null)} /> };
}

/** Under what Plex found: the same words among everything there is. Says nothing while Seerr isn't connected. */
export function NotOnPlex({ hass, query }: { hass: Hass | null; query: string }) {
  const [found, setFound] = useState<Wanted[] | null>(null);
  const [quiet, setQuiet] = useState(false);
  const { call, setOpen, sheet } = useSheet(hass, (w) => setFound((l) => l && l.map((x) => (x.id === w.id && x.kind === w.kind ? { ...x, status: 'On its way', can_request: false } : x))));
  useEffect(() => {
    let gone = false;
    setFound(null);
    const id = window.setTimeout(() => {
      call<{ items: Wanted[] }>({ action: 'find', query }).then((r) => { if (!gone) { setFound(r.items); setQuiet(false); } }).catch(() => { if (!gone) setQuiet(true); });
    }, 500);
    return () => { gone = true; window.clearTimeout(id); };
  }, [call, query]);
  if (quiet) return null;
  const items = (found || []).filter((i) => i.status !== 'On Plex');
  if (found && !items.length) return null;
  return (
    <>
      <h3>Not on Plex yet: tap to request</h3>
      {!found ? <div className="nt-empty"><LoaderCircle className="spin" size={36} /></div>
        : <div className="px-grid">{items.map((i) => <Card key={`${i.kind}${i.id}`} item={i} onOpen={setOpen} />)}</div>}
      {sheet}
    </>
  );
}

export function Requests({ hass }: { hass: Hass | null }) {
  const [list, setList] = useState<Wanted[] | null>(null);
  const [error, setError] = useState('');
  const { call, setOpen, sheet } = useSheet(hass, () => {});
  const load = useCallback(() => {
    setError('');
    call<{ requests: Wanted[] }>({ action: 'list' }).then((r) => setList(r.requests)).catch((e) => setError(words(e)));
  }, [call]);
  useEffect(load, [load]);
  return (
    <div className="nt-scroll">
      {error ? <div className="nt-empty"><TriangleAlert size={48} /><b>{error}</b>{/connected/.test(error)
        ? <span>In Home Assistant: Settings, Devices &amp; services, Add integration, Seerr.</span> : <button type="button" className="px-again" onClick={load}>Try again</button>}</div>
        : !list ? <div className="nt-empty"><LoaderCircle className="spin" size={40} /></div>
          : list.length ? <div className="px-grid">{list.map((i, n) => <Card key={`${i.kind}${i.id}-${n}`} item={i} onOpen={setOpen} />)}</div>
            : <div className="nt-empty"><Clapperboard size={48} /><b>No requests yet</b><span>Search for a movie or series, and tap it when it isn’t on Plex.</span></div>}
      {sheet}
    </div>
  );
}
