/* Penny fork: what Penny remembers about the family (penny-view-assist penny/memory.py).
   Everyone can read, correct and remove it here; every change can be undone for a month. */
import { useCallback, useEffect, useState } from 'react';
import { Brain, Plus, Trash2, Undo2, X } from 'lucide-react';
import type { Hass } from './useParentHass';
import { ask } from './useResearch';
import { changeText, groupFacts, whoText, type Fact, type LogEntry } from './memory';
import './notes.css';
import './memory.css';

const SENSOR = 'sensor.penny_memory';

export function MemoryView({ hass }: { hass: Hass | null }) {
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [edit, setEdit] = useState<Fact | 'new' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const sensor = hass?.states[SENSOR];
  const ready = !!sensor;
  const sig = sensor?.last_updated;
  const load = useCallback(async () => {
    if (!hass || !ready) return;
    try {
      const r = await ask<{ facts: Fact[]; log: LogEntry[] }>(hass, 'penny_memory', { action: 'list' });
      setFacts(r.facts); setLog(r.log);
    } catch (e) { console.warn('Penny: memory', e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hass?.callWS, ready]);
  useEffect(() => { void load(); }, [sig, load]);
  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 5000); };
  const run = async (data: Record<string, unknown>, ok: string) => {
    if (!hass) return;
    try { await ask(hass, 'penny_memory', { ...data, source: 'wall' }); say(ok); } catch (e) { say(e instanceof Error && e.message ? e.message : 'Couldn’t save that. Try again.'); }
    void load();
  };
  const recent = log.filter((l) => !l.undone).slice(0, 12);

  return (
    <div className="nt-view">
      <div className="nt-head">
        <div className="nt-title"><h1>Memory</h1><span>What Penny knows about us · Say “Hey Penny, remember…” or tap one to fix it</span></div>
        {ready && <button type="button" className="nt-new" onClick={() => setEdit('new')}><Plus size={26} />Add</button>}
      </div>
      <div className="nt-scroll">
        {!ready && <div className="nt-empty"><Brain size={48} /><b>Penny’s memory isn’t available</b><span>View Assist needs an update in Home Assistant.</span></div>}
        {ready && facts?.length === 0 && <div className="nt-empty"><Brain size={48} /><b>Nothing yet</b><span>Tell Penny something that stays true, like who picks up on Tuesdays.</span></div>}
        <div className="mm-groups">
          {groupFacts(facts || []).map(([about, rows]) => (
            <section key={about} className="mm-group">
              <h2>{about}</h2>
              {rows.map((f) => (
                <button key={f.id} type="button" className="mm-fact" onClick={() => setEdit(f)}>
                  <span>{f.text}</span><small>{whoText(f)}</small>
                </button>
              ))}
            </section>
          ))}
        </div>
        {recent.length > 0 && (
          <section className="mm-log">
            <h2>Recent changes</h2>
            {recent.map((l) => (
              <div key={l.id}><p>{changeText(l)}</p><button type="button" onClick={() => run({ action: 'undo', id: l.id }, 'Undone')}><Undo2 size={22} />Undo</button></div>
            ))}
          </section>
        )}
      </div>
      {edit && (
        <Editor
          key={edit === 'new' ? 'new' : edit.id}
          fact={edit === 'new' ? null : edit}
          subjects={groupFacts(facts || []).map(([a]) => a)}
          onClose={() => setEdit(null)}
          onSave={(text, about) => { const f = edit; setEdit(null); void run(f === 'new' ? { action: 'add', text, about } : { action: 'change', id: f.id, text, about }, 'Saved'); }}
          onForget={() => { if (edit !== 'new') { const f = edit; setEdit(null); void run({ action: 'remove', id: f.id }, 'Forgotten'); } }}
        />
      )}
      {toast && <div className="nt-toast">{toast}</div>}
    </div>
  );
}

function Editor({ fact, subjects, onClose, onSave, onForget }: {
  fact: Fact | null; subjects: string[]; onClose: () => void; onSave: (text: string, about: string) => void; onForget: () => void;
}) {
  const [text, setText] = useState(fact?.text || '');
  const [about, setAbout] = useState(fact?.about || '');
  const [sure, setSure] = useState(false);
  const changed = !!text.trim() && (text.trim() !== (fact?.text || '') || about.trim() !== (fact?.about || ''));
  const leave = () => { if (changed) onSave(text.trim(), about.trim()); else onClose(); };
  useEffect(() => {
    if (!sure) return undefined;
    const id = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(id);
  }, [sure]);
  return (
    <div className="nt-backdrop" onClick={leave}>
      <div className="nt-edit" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={fact ? 'Fix this' : 'Something to remember'}>
        <div className="top">
          <input value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Who or what is it about?" aria-label="About" />
          <button type="button" className="x" onClick={onClose} aria-label="Close without saving"><X size={30} /></button>
        </div>
        <div className="mm-subjects">
          {subjects.slice(0, 10).map((s) => <button key={s} type="button" className={s === about ? 'on' : ''} onClick={() => setAbout(s)}>{s}</button>)}
        </div>
        <textarea value={text} maxLength={240} onChange={(e) => setText(e.target.value)} placeholder="One sentence that stays true" aria-label="Fact" rows={3} />
        <p className="mm-hint">Everyone in the kitchen can read this. No codes or passwords.</p>
        <div className="btns">
          <button type="button" className="save" onClick={leave}>{changed || !fact ? 'Save' : 'Done'}</button>
          {fact && <button type="button" className="danger" onClick={() => (sure ? onForget() : setSure(true))}><Trash2 size={22} />{sure ? 'Tap again to forget' : 'Forget'}</button>}
        </div>
      </div>
    </div>
  );
}
