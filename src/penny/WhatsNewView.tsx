/**
 * Penny fork: What's new. On top, changes that wait for a yes (Approve.tsx), then the ones the
 * family asked Penny for by voice and where they stand; below, everything that changed, read from GitHub by Home Assistant.
 */
import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, GitPullRequest, LoaderCircle, Sparkles } from 'lucide-react';
import type { Hass } from './useParentHass';
import { dayName } from './report';
import { CHANGES_SENSOR, ask, installedState, type ChangeLog, type ChangeRequest } from './useResearch';
import { Approve } from './Approve';
import './notes.css';
import './research.css';

const STATUS: Record<string, [string, string]> = {
  started: ['Being worked on', 'run'], ready: ['Waiting for John to approve', 'wait'], merged: ['Approved', 'ok'],
  no_pr: ['Nothing came back', 'off'],
};

export function WhatsNewView({ hass }: { hass: Hass | null }) {
  const [log, setLog] = useState<ChangeLog | null>(null);
  const [failed, setFailed] = useState(false);
  const [app, setApp] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string[]>([]);
  const sig = hass?.states[CHANGES_SENSOR]?.last_updated;
  useEffect(() => {
    if (!hass) return undefined;
    let live = true;
    ask<ChangeLog>(hass, 'penny_change', { action: 'log' })
      .then((r) => { if (live) { setLog(r); setFailed(false); } })
      .catch((e) => { console.warn('Penny: changes', e); if (live) setFailed(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, hass?.callWS]);

  const now = new Date();
  // What was turned down or forgotten is nobody's news. What waits for a yes has a card of its own above.
  const asked = (log?.requests || []).filter((r) => !['closed', 'not_merged'].includes(r.status) && !(r.status === 'ready' && r.pull_requests.some((p) => waiting.includes(p.url))));
  const rows = (log?.changes || []).filter((r) => !app || r.app === app);
  const apps = [...new Set((log?.changes || []).map((r) => r.app))];
  const days: { day: string; rows: typeof rows }[] = [];
  for (const r of rows) {
    const day = dayName(r.at, now);
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(r);
  }
  return (
    <div className="nt-view rq-view">
      <div className="nt-head"><div className="nt-title"><h1>What’s new</h1><span>Say “Hey Penny, make the clock bigger” to ask for a change</span></div></div>
      <div className="nt-scroll">
        {failed && !log && <div className="nt-empty"><Sparkles size={48} /><b>Couldn’t load the changes</b><span>Home Assistant didn’t answer. Come back in a minute.</span></div>}
        <Approve hass={hass} onWaiting={setWaiting} />
        {!!asked.length && <h2 className="wn-h">Asked for</h2>}
        {asked.map((r) => <Request key={r.id} r={r} now={now} />)}
        {!!log?.changes.length && (
          <div className="wn-top"><h2 className="wn-h">Changelog</h2>
            <div className="wn-apps">{apps.map((a) => <button key={a} type="button" className={app === a ? 'on' : ''} aria-pressed={app === a} onClick={() => setApp(app === a ? null : a)}>{a}</button>)}</div>
          </div>
        )}
        {days.map((d) => (
          <section key={d.day} className="wn-day"><h3>{d.day}</h3>
            {d.rows.map((r) => (
              <div key={r.repo + r.sha} className="wn-row">
                <span className="tx">{r.title}</span>
                {installedState(r, log!.changes, hass!) === 'new' && <em>Not installed yet</em>}
                <small>{r.app}{r.version ? ` ${r.version.replace('penny.', '')}` : ''}</small>
              </div>
            ))}
          </section>
        ))}
        {!!log?.missing.length && <p className="wn-note">GitHub didn’t answer for: {log.missing.join(', ')}. Showing what was loaded before.</p>}
      </div>
    </div>
  );
}

function Request({ r, now }: { r: ChangeRequest; now: Date }) {
  const [text, cls] = STATUS[r.status] || [r.status, 'off'];
  const Icon = cls === 'run' ? LoaderCircle : cls === 'wait' ? GitPullRequest : cls === 'ok' ? CircleCheck : CircleX;
  return (
    <div className={`wn-req ${cls}`}>
      <Icon size={32} className={cls === 'run' ? 'spin' : ''} />
      <div><b>{r.request}</b><span><em>{text}</em> · {dayName(r.at, now)}</span></div>
    </div>
  );
}
