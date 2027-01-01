/**
 * Penny fork: changes that wait for a yes, with a picture of what they do. Merging takes the PIN, which Home Assistant
 * checks (penny-view-assist penny/deploy.py); after that the change installs itself and the strip on top says how far it is.
 */
import { useCallback, useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Clock, Delete, ExternalLink, LoaderCircle, Rocket, X } from 'lucide-react';
import type { Hass } from './useParentHass';
import { toBlocks } from './report';
import { Spans } from './ResearchView';
import { WebLink } from './web';
import { UpdateSheet } from './Update';
import { CHANGES_SENSOR, DEPLOY_SENSOR, deployText, type Pull, type Pulls } from './useResearch';

const WS = 'view_assist/penny_deploy';
const words = (e: unknown) => (e as { message?: string })?.message || 'That didn’t work. Try again in a minute.';

export function Approve({ hass, onWaiting }: { hass: Hass | null; onWaiting: (urls: string[]) => void }) {
  const [data, setData] = useState<Pulls | null>(null);
  const [asking, setAsking] = useState<Pull | null>(null);
  const [now, setNow] = useState(false);
  const [picture, setPicture] = useState<{ alt: string; url: string } | null>(null);
  const deploy = hass?.states[DEPLOY_SENSOR];
  const ready = !!deploy;
  const sig = `${deploy?.last_updated} ${hass?.states[CHANGES_SENSOR]?.last_updated}`;

  const load = useCallback(async () => {
    if (!hass || !ready) return;
    try {
      const d = await hass.callWS<Pulls>({ type: WS, action: 'list' });
      setData(d);
      onWaiting(d.pulls.map((p) => p.url));
    } catch (e) { console.warn('Penny: pull requests', e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hass?.callWS, ready, onWaiting]);
  useEffect(() => { void load(); }, [sig, load]);
  // While GitHub is still testing one, look again soon: somebody may be waiting to press the button.
  const testing = !!data?.pulls.some((p) => p.checks === 'running');
  useEffect(() => {
    const id = window.setInterval(() => void load(), testing ? 25000 : 120000);
    return () => window.clearInterval(id);
  }, [load, testing]);

  const status = deployText(deploy?.state, deploy?.attributes as Record<string, string>);
  return (
    <>
      {status && (
        <div className={`wn-req ap-status ${status.bad ? 'bad' : 'run'}`} role="status">
          {status.bad ? <CircleAlert size={32} /> : status.busy ? <LoaderCircle size={32} className="spin" /> : <Clock size={32} />}
          <div><b>{status.text}</b><span>{status.sub}</span></div>
          {(deploy?.state === 'waiting' || status.bad) && <button type="button" className="up-go" onClick={() => setNow(true)}>{status.bad ? 'Try again' : 'Install now'}</button>}
        </div>
      )}
      {now && hass && <UpdateSheet hass={hass} onClose={() => setNow(false)} />}
      {!!data?.pulls.length && <h2 className="wn-h">Waiting for a yes</h2>}
      {data?.error && <p className="wn-note">{data.error} This may not be the latest.</p>}
      {data?.pulls.map((p) => <Card key={`${p.repo}${p.number}`} p={p} canMerge={data.can_merge} onPicture={setPicture} onMerge={() => setAsking(p)} />)}
      {asking && <PinPad p={asking} hass={hass!} onClose={() => setAsking(null)} onMerged={() => {
        setData((d) => d && { ...d, pulls: d.pulls.filter((x) => x !== asking) });
        setAsking(null);
      }} />}
      {picture && (
        <div className="ap-full" role="dialog" aria-label={picture.alt || 'Preview'} onClick={() => setPicture(null)}>
          <img src={picture.url} alt={picture.alt} />
          <button type="button" aria-label="Close"><X size={40} /></button>
        </div>
      )}
    </>
  );
}

function Card({ p, canMerge, onPicture, onMerge }: { p: Pull; canMerge: boolean; onPicture: (x: { alt: string; url: string }) => void; onMerge: () => void }) {
  const [all, setAll] = useState(false);
  const why = p.checks === 'failed' ? 'Its tests failed, so it can’t be merged from here.'
    : p.fits === false ? 'It clashes with something newer, so it needs a fix first.' : null;
  return (
    <article className="ap-card">
      <header><h3>{p.title}</h3><small>{p.app}</small></header>
      {p.pictures.length > 0
        ? <div className="ap-pictures">{p.pictures.map((x) => (
          <button key={x.url} type="button" onClick={() => onPicture(x)} aria-label={`See larger: ${x.alt || 'preview'}`}><img src={x.url} alt={x.alt} /><span>{x.alt}</span></button>
        ))}</div>
        : <p className="ap-none">No picture came with this one.</p>}
      <div className={`ap-text${all ? ' all' : ''}`}>
        {toBlocks(p.text).map((b, n) => {
          if (b.kind === 'h') return <h4 key={n}>{b.text}</h4>;
          if (b.kind === 'p') return <p key={n}><Spans text={b.text} /></p>;
          if (b.kind === 'table') return null;
          const List = b.kind;
          return <List key={n}>{b.items.map((t, k) => <li key={k}><Spans text={t} /></li>)}</List>;
        })}
      </div>
      {!all && p.text.length > 260 && <button type="button" className="ap-more" onClick={() => setAll(true)}>Read all of it</button>}
      <p className={`ap-check ${why ? 'bad' : p.checks}`}>
        {why ? <><CircleAlert size={24} />{why}</>
          : p.checks === 'ok' ? <><CircleCheck size={24} />Its tests passed</>
            : p.checks === 'running' ? <><LoaderCircle size={24} className="spin" />Its tests are still running</>
              : <><CircleAlert size={24} />It wasn’t tested on GitHub</>}
      </p>
      <footer>
        {canMerge && <button type="button" className="ap-go" disabled={!!why || p.checks === 'running'} onClick={onMerge}><Rocket size={28} />Merge and install</button>}
        <WebLink url={p.url} className="ap-link"><ExternalLink size={24} />Open on GitHub</WebLink>
      </footer>
      {!canMerge && <p className="wn-note">To merge from here, a GitHub key and a PIN have to be filled in first.</p>}
    </article>
  );
}

export function PinPad({ p, hass, onClose, onMerged }: { p: Pull; hass: Hass; onClose: () => void; onMerged: () => void }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const press = (n: string) => { setError(null); setPin((x) => (x.length < 12 ? x + n : x)); };
  const send = async () => {
    setBusy(true);
    try {
      await hass.callWS({ type: WS, action: 'merge', repo: p.repo, number: p.number, sha: p.sha, pin });
      onMerged();
    } catch (e) { setError(words(e)); setPin(''); setBusy(false); }
  };
  return (
    <div className="nt-backdrop ap-back" role="dialog" aria-label="PIN">
      <div className="ap-pad">
        <button type="button" className="ap-x" aria-label="Close" onClick={onClose} disabled={busy}><X size={34} /></button>
        <h3>Merge and install</h3>
        <p>{p.title}</p>
        <div className="ap-dots" aria-label={`${pin.length} digits`}>{pin ? [...pin].map((_, i) => <i key={i} />) : <span>Enter the PIN</span>}</div>
        <p className="ap-error" role="alert">{error}</p>
        <div className="ap-keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => <button key={n} type="button" disabled={busy} onClick={() => press(n)}>{n}</button>)}
          <button type="button" aria-label="Delete" disabled={busy} onClick={() => setPin((x) => x.slice(0, -1))}><Delete size={36} /></button>
          <button type="button" disabled={busy} onClick={() => press('0')}>0</button>
          <button type="button" className="go" aria-label="Merge" disabled={busy || pin.length < 4} onClick={() => void send()}>{busy ? <LoaderCircle size={36} className="spin" /> : 'OK'}</button>
        </div>
      </div>
    </div>
  );
}
