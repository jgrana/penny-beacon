/**
 * Penny fork: updates that are ready. A banner on the dashboard and a button in Settings open the same window, which says
 * what is new and installs it at once. Home Assistant does the installing (penny-view-assist penny/deploy.py); without the
 * button it waits for a quiet moment. No PIN: what can be installed here was merged and tested before.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Download, LoaderCircle, X } from 'lucide-react';
import { useParentHass, type Hass } from './useParentHass';
import { DEPLOY_SENSOR, deployText } from './useResearch';
import whale from './penny-whale.svg';
import './update.css';

const WS = 'view_assist/penny_deploy';
export interface Latest {
  updates: { repo: string; app: string; version: string; ready: boolean; titles: string[] }[];
  have: Record<string, string>; busy: string;
}

const short = (v = '') => v.replace(/^.*penny\./, '');
const WORKING = ['installing', 'restarting'];
const statusOf = (hass: Hass | null) => {
  const s = hass?.states[DEPLOY_SENSOR];
  return { state: s?.state || '', at: s?.last_updated, text: deployText(s?.state, s?.attributes as Record<string, string>) };
};

export function UpdateBanner({ hass }: { hass: Hass }) {
  const [open, setOpen] = useState(false);
  const { state, text } = statusOf(hass);
  const working = WORKING.includes(state);
  return (
    <>
      {text && (working || state === 'waiting') && (
        <button type="button" className={`up-banner ${working ? 'busy' : ''}`} onClick={() => setOpen(true)}>
          {working ? <LoaderCircle size={36} className="ph-spin" /> : <img src={whale} alt="" />}
          <span><b>{working ? text.text : 'Update available'}</b><small>{text.sub}</small></span>
          {!working && <em><Download size={26} />Install</em>}
        </button>
      )}
      {open && <UpdateSheet hass={hass} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The row in Beacon's settings. Nothing outside Home Assistant, or while Penny's part there is missing. */
export function UpdateSettings() {
  const hass = useParentHass();
  const [open, setOpen] = useState(false);
  const { state, text } = statusOf(hass);
  if (!hass || !state) return null;
  return (
    <>
      <h2 className="settings-section-title">Penny updates</h2>
      <div className="settings-group" style={{ marginBottom: 32 }}>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{text ? text.text : 'New versions of Penny'}</div>
            <div className="settings-row-sublabel">{text ? text.sub : 'They install themselves when nobody is using the screen. The button doesn’t wait.'}</div>
          </div>
          <button type="button" className="up-setting" onClick={() => setOpen(true)}><Download size={20} />{state === 'waiting' ? 'Install now' : 'Check and install'}</button>
        </div>
      </div>
      {open && <UpdateSheet hass={hass} onClose={() => setOpen(false)} />}
    </>
  );
}

const RETRY_MS = 15000;

export function UpdateSheet({ hass, onClose }: { hass: Hass; onClose: () => void }) {
  const [data, setData] = useState<Latest | null>(null);
  const [error, setError] = useState('');
  /** Pressed: from then on the sensor says how far it is. */
  const [sent, setSent] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const { state, at, text } = statusOf(hass);
  const ws = useRef(hass.callWS);
  ws.current = hass.callWS;
  const call = useCallback(async (action: 'latest' | 'install') => {
    try {
      const d = await ws.current<Latest>({ type: WS, action });
      setData(d);
      setError('');
      return d;
    } catch (e) {
      const { code, message } = (e || {}) as { code?: string; message?: string };
      setError(code === 'unclear' && message ? message : 'Penny didn’t answer. Try again in a minute.');
      return null;
    }
  }, []);
  // Again when something was installed, and while an update is still being tested.
  useEffect(() => { if (!WORKING.includes(state)) void call('latest'); }, [call, round, state]);
  const making = !!data?.updates.length && !data.updates.some((u) => u.ready);
  useEffect(() => {
    if (!making && !error) return undefined;
    const id = window.setTimeout(() => setRound((n) => n + 1), RETRY_MS);
    return () => window.clearTimeout(id);
  }, [making, error, round]);

  const install = async () => {
    setSent(at || '');
    if (!(await call('install'))) setSent(null);
  };
  const failed = sent !== null && state === 'failed' && at !== sent;
  const some = data?.updates || [];
  const working = WORKING.includes(state) || (sent !== null && !failed && some.length > 0);
  const penny = some.some((u) => u.app === 'Penny' && u.ready);
  return createPortal(
    <div className="up-back" role="dialog" aria-label="Penny updates" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="up-sheet">
        <button type="button" className="up-x" aria-label="Close" onClick={onClose}><X size={34} /></button>
        <img src={whale} alt="" className={working ? 'go' : ''} />
        {working ? (
          <div role="status"><h3>{WORKING.includes(state) && text ? text.text : 'Starting…'}</h3>
            <p>{WORKING.includes(state) && text ? text.sub : 'The screen may go blank for a minute or two. It comes back by itself.'}</p></div>
        ) : !data ? (
          error ? <p className="up-bad" role="alert"><CircleAlert size={26} />{error}</p> : <h3><LoaderCircle size={34} className="ph-spin" />Looking for updates</h3>
        ) : !some.length ? (
          <><h3><CircleCheck size={34} className="ok" />You have the latest</h3><p>There is nothing to install.</p></>
        ) : (
          <>
            <h3>{making ? 'Almost ready' : 'Update available'}</h3>
            <ul>{some.flatMap((u) => (u.titles.length ? u.titles : [`A new version of ${u.app === 'Penny' ? 'Penny' : 'this screen'}`]).map((t, i) => <li key={u.repo + i}>{t}</li>))}</ul>
            {making && <p><LoaderCircle size={24} className="ph-spin" />It is still being tested. The button works as soon as that is done.</p>}
            {failed && <p className="up-bad" role="alert"><CircleAlert size={26} />It didn’t install. The old version keeps running.</p>}
            {error && <p className="up-bad" role="alert"><CircleAlert size={26} />{error}</p>}
            {!making && data.busy && (
              <p className="up-warn"><CircleAlert size={26} /><span>Right now {data.busy}. {/timer/.test(data.busy)
                ? 'It keeps counting, but it rings late if it ends during the update.' : /wall/.test(data.busy) ? '' : 'Installing now interrupts that.'}</span></p>
            )}
            {!making && <p>{penny ? 'Penny is away for two or three minutes, and the screen may go blank. Both come back by themselves.' : 'This screen goes blank for about a minute and comes back by itself.'}</p>}
            <footer>
              <button type="button" onClick={onClose}>Later</button>
              <button type="button" className="go" disabled={making} onClick={() => void install()}><Download size={28} />Install now</button>
            </footer>
          </>
        )}
        {data && <small>This screen: {short(data.have['Wall screen'])} · Penny: {short(data.have.Penny)}</small>}
      </div>
    </div>, document.body);
}
