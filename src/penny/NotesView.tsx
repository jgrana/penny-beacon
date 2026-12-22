/* Penny fork: long-lasting family notes (sitter instructions, Wi-Fi, sizes, codes).
   One of them can stick to the dashboard. See useNotes.ts for where they live. */
import { useEffect, useState } from 'react';
import { Pin, PinOff, Plus, StickyNote, Trash2, X } from 'lucide-react';
import type { Hass } from './useParentHass';
import { useNotes, type Note } from './useNotes';
import './notes.css';

export function NotesView({ hass }: { hass: Hass | null }) {
  const { notes, pinnedId, pin, save, remove, ready } = useNotes(hass);
  const [edit, setEdit] = useState<Note | 'new' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 3500); };
  const run = async (work: () => Promise<unknown>, ok?: string) => {
    try { await work(); if (ok) say(ok); } catch (e) { console.warn('Penny: notes', e); say('Couldn’t save that. Try again.'); }
  };
  const togglePin = (n: Note) => run(() => pin(n.uid === pinnedId ? '' : n.uid),
    n.uid === pinnedId ? 'Taken off the dashboard' : 'Stuck to the dashboard');
  const sorted = [...(notes || [])].sort((a, b) => Number(b.uid === pinnedId) - Number(a.uid === pinnedId));

  return (
    <div className="nt-view">
      <div className="nt-head">
        <div className="nt-title"><h1>Notes</h1><span>One can stick to the dashboard · Say “Hey Penny, make a note”</span></div>
        {ready && <button type="button" className="nt-new" onClick={() => setEdit('new')}><Plus size={26} />New note</button>}
      </div>
      <div className="nt-scroll">
        {!ready && <div className="nt-empty"><StickyNote size={48} /><b>Notes aren’t available</b><span>The Notes list is missing in Home Assistant.</span></div>}
        {ready && notes?.length === 0 && (
          <div className="nt-empty"><StickyNote size={48} /><b>No notes yet</b><span>Good ones to start with: sitter instructions, Wi-Fi, clothing sizes.</span></div>
        )}
        <div className="nt-grid">
          {sorted.map((n) => (
            <div key={n.uid} className={`nt-card ${n.uid === pinnedId ? 'on' : ''}`}>
              <button type="button" className="nt-open" onClick={() => setEdit(n)}><b>{n.title}</b>{n.text && <p>{n.text}</p>}</button>
              <button type="button" className="nt-pin" onClick={() => togglePin(n)} aria-pressed={n.uid === pinnedId}
                aria-label={n.uid === pinnedId ? `Take ${n.title} off the dashboard` : `Stick ${n.title} to the dashboard`}>
                <Pin size={24} />{n.uid === pinnedId ? 'On dashboard' : 'Stick'}
              </button>
            </div>
          ))}
        </div>
      </div>
      {edit && (
        <NoteEditor
          key={edit === 'new' ? 'new' : edit.uid}
          note={edit === 'new' ? null : edit}
          pinned={edit !== 'new' && edit.uid === pinnedId}
          onClose={() => setEdit(null)}
          onSave={(title, text) => { const uid = edit === 'new' ? null : edit.uid; setEdit(null); run(() => save(uid, title, text)); }}
          onPin={() => { if (edit !== 'new') togglePin(edit); }}
          onDelete={() => { if (edit !== 'new') { const n = edit; setEdit(null); run(() => remove(n.uid), `Deleted ${n.title}`); } }}
        />
      )}
      {toast && <div className="nt-toast">{toast}</div>}
    </div>
  );
}

function NoteEditor({ note, pinned, onClose, onSave, onPin, onDelete }: {
  note: Note | null; pinned: boolean; onClose: () => void;
  onSave: (title: string, text: string) => void; onPin: () => void; onDelete: () => void;
}) {
  const [title, setTitle] = useState(note?.title || '');
  const [text, setText] = useState(note?.text || '');
  const [sure, setSure] = useState(false);
  const changed = title.trim() !== (note?.title || '') || text.trim() !== (note?.text || '');
  // A stray tap outside must not throw away typing.
  const leave = () => { if (changed && (title.trim() || text.trim())) onSave(title, text); else onClose(); };
  useEffect(() => {
    if (!sure) return undefined;
    const id = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(id);
  }, [sure]);
  return (
    <div className="nt-backdrop" onClick={leave}>
      <div className="nt-edit" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={note ? note.title : 'New note'}>
        <div className="top">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" autoFocus={!note} />
          <button type="button" className="x" onClick={onClose} aria-label="Close without saving"><X size={30} /></button>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write the note" aria-label="Note" rows={9} />
        <div className="btns">
          <button type="button" className="save" onClick={leave}>{changed || !note ? 'Save' : 'Done'}</button>
          {note && <button type="button" onClick={onPin}>{pinned ? <PinOff size={22} /> : <Pin size={22} />}{pinned ? 'Take off dashboard' : 'Stick to dashboard'}</button>}
          {note && (
            <button type="button" className="danger" onClick={() => (sure ? onDelete() : setSure(true))}>
              <Trash2 size={22} />{sure ? 'Tap again to delete' : 'Delete'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
