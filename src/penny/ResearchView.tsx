/**
 * Penny fork: everything the family asked Penny to research. Running ones on top with what
 * they are doing, then past ones; tapping one opens the write-up. Penny opens it here by
 * herself when it is done (penny_open {view: research, id, auto}).
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, ExternalLink, LoaderCircle, RefreshCw, Search, TextSearch, Trash2, TriangleAlert } from 'lucide-react';
import type { Hass } from './useParentHass';
import { dayName, siteOf, toBlocks, toSpans } from './report';
import { ask, isRunning, stepText, useResearch, type ResearchItem, type ResearchReport, type Source } from './useResearch';
import { WebLink } from './web';
import './notes.css';
import './research.css';

/** A report Penny opened by herself goes away when nobody touches it. */
const AUTO_CLOSE_MS = 10 * 60 * 1000;

export function ResearchView({ hass, open, onOpened, onIdle }: {
  hass: Hass | null; open: { id: string; auto?: boolean } | null; onOpened: () => void; onIdle: () => void;
}) {
  const { items, ready } = useResearch(hass);
  const [shown, setShown] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [question, setQuestion] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 5000); };

  useEffect(() => {
    if (!open) return;
    setShown(open.id); setAuto(!!open.auto); onOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!auto) return undefined;
    let id = window.setTimeout(onIdle, AUTO_CLOSE_MS);
    const again = () => { window.clearTimeout(id); id = window.setTimeout(onIdle, AUTO_CLOSE_MS); };
    const el = root.current;
    el?.addEventListener('pointerdown', again); el?.addEventListener('touchstart', again); el?.addEventListener('scroll', again, true);
    return () => {
      window.clearTimeout(id);
      el?.removeEventListener('pointerdown', again); el?.removeEventListener('touchstart', again); el?.removeEventListener('scroll', again, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  const act = async (data: Record<string, unknown>, ok?: string) => {
    try { await ask(hass!, 'penny_research', data); if (ok) say(ok); return true; } catch (e) { say((e as Error).message || 'That didn’t work.'); return false; }
  };
  const start = async () => {
    const q = question.trim();
    if (!q) return;
    // The same script Penny uses: it adds the town, which this public code doesn't know.
    try { await ask(hass!, 'penny_research_start', { question: q }, 'script'); setQuestion(''); say('Looking into it'); } catch (e) { say((e as Error).message || 'That didn’t work.'); }
  };

  const running = (items || []).filter((i) => isRunning(i.status));
  const past = (items || []).filter((i) => !isRunning(i.status));

  return (
    <div className="nt-view rq-view" ref={root}>
      {shown && hass ? (
        <Report hass={hass} id={shown} onBack={() => { setShown(null); setAuto(false); }}
          onDelete={async () => { if (await act({ action: 'delete', id: shown }, 'Deleted')) setShown(null); }}
          onRetry={async () => { if (await act({ action: 'retry', id: shown }, 'Looking into it again')) setShown(null); }} />
      ) : (
        <>
          <div className="nt-head"><div className="nt-title"><h1>Research</h1><span>Say “Hey Penny, research the best booster seats”</span></div></div>
          <div className="nt-scroll">
            {!ready && <div className="nt-empty"><TextSearch size={48} /><b>Research isn’t available</b><span>Penny’s part in Home Assistant isn’t installed or still starting.</span></div>}
            {ready && (
              <form className="rq-ask" onSubmit={(e) => { e.preventDefault(); void start(); }}>
                <Search size={26} />
                <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What should Penny look into?" aria-label="Question to research" maxLength={500} />
                <button type="submit" disabled={!question.trim()}>Research</button>
              </form>
            )}
            {running.map((i) => (
              <div key={i.id} className="rq-run">
                <LoaderCircle className="spin" size={34} />
                <div><b>{i.title || i.question}</b><span>{stepText(i.status, i.pages)}{i.who ? ` · for ${i.who}` : ''}</span></div>
              </div>
            ))}
            {ready && items && !items.length && (
              <div className="nt-empty"><TextSearch size={48} /><b>Nothing yet</b><span>Good ones to try: comparing things to buy, weekend trips, how to fix something.</span></div>
            )}
            {past.map((i) => <Row key={i.id} item={i} onOpen={() => setShown(i.id)} />)}
          </div>
        </>
      )}
      {toast && <div className="nt-toast">{toast}</div>}
    </div>
  );
}

/** The photo from each page Penny used, with its source number. One that doesn't load just isn't there. */
export function Pictures({ sources }: { sources: Source[] }) {
  const [bad, setBad] = useState<string[]>([]);
  const list = sources.filter((s) => s.image?.startsWith('https://') && !bad.includes(s.image)).slice(0, 6);
  if (!list.length) return null;
  return (
    <div className={`rq-pics n${list.length}`}>
      {list.map((s) => (
        <figure key={s.n}>
          <WebLink url={s.url} className="go">
            <img src={s.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
              onError={() => setBad((b) => [...b, s.image!])} />
            <figcaption><i>{s.n}</i><span>{s.title}<small>{siteOf(s.url)}</small></span></figcaption>
          </WebLink>
        </figure>
      ))}
    </div>
  );
}

function Row({ item, onOpen }: { item: ResearchItem; onOpen: () => void }) {
  const failed = item.status === 'failed';
  return (
    <button type="button" className={`rq-row ${failed ? 'failed' : ''}`} onClick={onOpen}>
      <div className="tx">
        <b>{!failed && !item.opened && <i className="dot" aria-label="Not read yet" />}{item.title || item.question}</b>
        <p>{failed ? item.error || 'It didn’t finish.' : item.answer?.replace(/\s*\[[\d,\s]+\]/g, '')}</p>
        <span>{dayName(item.at, new Date())}{item.who ? ` · ${item.who}` : ''}</span>
      </div>
      {failed ? <TriangleAlert size={28} /> : <ChevronRight size={30} />}
    </button>
  );
}

/** The page behind each source number, so the numbers in the text open it. */
const Links = createContext<Record<string, string>>({});

function Refs({ t }: { t: string }) {
  const urls = useContext(Links);
  return <sup>{t.split(/\s*,\s*/).map((n, i) => <span key={n}>{i > 0 && ', '}<WebLink url={urls[n]} label={`Source ${n}`}>{n}</WebLink></span>)}</sup>;
}

export function Spans({ text }: { text: string }) {
  return <>{toSpans(text).map((s, i) => (s.k === 'b' ? <b key={i}>{s.t}</b> : s.k === 'ref' ? <Refs key={i} t={s.t} /> : <span key={i}>{s.t}</span>))}</>;
}

function Report({ hass, id, onBack, onDelete, onRetry }: { hass: Hass; id: string; onBack: () => void; onDelete: () => void; onRetry: () => void }) {
  const [item, setItem] = useState<ResearchReport | null>(null);
  const [gone, setGone] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    let live = true;
    setItem(null); setGone(false);
    ask<ResearchReport>(hass, 'penny_research', { action: 'read', id })
      .then((r) => { if (live) setItem(r); })
      .catch(() => { if (live) setGone(true); });
    ask(hass, 'penny_research', { action: 'opened', id }).catch(() => { /* only a marker */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (!sure) return undefined;
    const t = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(t);
  }, [sure]);

  return (
    <>
      <div className="nt-head rq-head">
        <button type="button" className="rq-back" onClick={onBack} aria-label="All research"><ArrowLeft size={30} /></button>
        <div className="nt-title"><h1>{item?.title || (gone ? 'Not found' : '…')}</h1>
          {item && <span>{dayName(item.at, new Date())}{item.who ? ` · asked by ${item.who}` : ''}{item.sources ? ` · ${item.sources.length} sources` : ''}</span>}</div>
      </div>
      <div className="nt-scroll rq-report" key={id}>
        {gone && <div className="nt-empty"><b>This research is gone</b></div>}
        {item && (
          <Links.Provider value={Object.fromEntries((item.sources || []).map((s) => [String(s.n), s.url]))}>
            <p className="q">“{item.question}”</p>
            {item.status === 'failed' && <div className="rq-answer bad"><p>{item.error || 'It didn’t finish.'}</p></div>}
            {isRunning(item.status) && <div className="rq-answer"><p>Still working on it: {stepText(item.status, item.pages)}.</p></div>}
            {item.answer && <div className="rq-answer"><b>In short</b><p><Spans text={item.answer} /></p></div>}
            <Pictures sources={item.sources || []} />
            {toBlocks(item.report || '').map((b, n) => {
              if (b.kind === 'h') return <h2 key={n}>{b.text}</h2>;
              if (b.kind === 'p') return <p key={n}><Spans text={b.text} /></p>;
              if (b.kind === 'table') {
                return (
                  <table key={n}>
                    <thead><tr>{b.head.map((c, k) => <th key={k}><Spans text={c} /></th>)}</tr></thead>
                    <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}><Spans text={c} /></td>)}</tr>)}</tbody>
                  </table>
                );
              }
              const List = b.kind;
              return <List key={n}>{b.items.map((t, k) => <li key={k}><Spans text={t} /></li>)}</List>;
            })}
            {!!item.sources?.length && (
              <div className="rq-src"><h2>Sources</h2><p className="hint">Tap one to read the page.</p>
                {item.sources.map((s) => (
                  <WebLink key={s.n} url={s.url} className="row"><i>{s.n}</i><span>{s.title}<small>{siteOf(s.url)}</small></span><ExternalLink size={22} /></WebLink>
                ))}
              </div>
            )}
            <div className="rq-btns">
              {!isRunning(item.status) && <button type="button" onClick={onRetry}><RefreshCw size={22} />{item.status === 'failed' ? 'Try again' : 'Research it again'}</button>}
              <button type="button" className="danger" onClick={() => (sure ? onDelete() : setSure(true))}><Trash2 size={22} />{sure ? 'Tap again to delete' : 'Delete'}</button>
            </div>
          </Links.Provider>
        )}
      </div>
    </>
  );
}
