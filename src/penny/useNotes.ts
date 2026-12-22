/**
 * Penny fork: family notes. Each note is an item on the Home Assistant to-do list
 * `todo.notes` (summary = title, description = text), so they live on the Pi, are
 * backed up with Home Assistant and can be edited from its phone app. The one note
 * that sticks to the dashboard is remembered by uid in `input_text.penny_pinned_note`.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Hass } from './useParentHass';

export const NOTES_LIST = 'todo.notes';
export const NOTES_PIN = 'input_text.penny_pinned_note';

export interface Note { uid: string; title: string; text: string }

export function toNotes(items: { uid: string; summary?: string; description?: string | null; status?: string }[]): Note[] {
  return items.filter((i) => i.status !== 'completed')
    .map((i) => ({ uid: i.uid, title: (i.summary || '').trim(), text: (i.description || '').trim() }));
}

/** A note needs a title; when only text was typed, its first line becomes the title. */
export function splitNote(title: string, text: string): { title: string; text: string } {
  const t = title.trim();
  const body = text.trim();
  if (t || !body) return { title: t, text: body };
  const [first, ...rest] = body.split('\n');
  if (first.length <= 60) return { title: first.trim(), text: rest.join('\n').trim() };
  return { title: `${first.slice(0, 40).replace(/\s+\S*$/, '')}…`, text: body };
}

export function useNotes(hass: Hass | null) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const conn = hass?.connection;
  const exists = !!hass?.states[NOTES_LIST];

  useEffect(() => {
    if (!conn || !exists) return undefined;
    let unsub: (() => void) | null = null;
    let gone = false;
    (conn.subscribeMessage as any)(
      (m: { items: any[] }) => setNotes(toNotes(m.items || [])),
      { type: 'todo/item/subscribe', entity_id: NOTES_LIST },
    ).then((u: () => void) => { if (gone) u(); else unsub = u; })
      .catch((e: unknown) => console.warn('Penny: notes', e));
    return () => { gone = true; if (unsub) unsub(); };
  }, [conn, exists]);

  const pinnedId = hass?.states[NOTES_PIN]?.state || '';
  const pinned = notes?.find((n) => n.uid === pinnedId) || null;

  const pin = useCallback((uid: string) => hass!.callService('input_text', 'set_value', { value: uid }, { entity_id: NOTES_PIN }), [hass]);

  const save = useCallback(async (uid: string | null, rawTitle: string, rawText: string) => {
    const { title, text } = splitNote(rawTitle, rawText);
    if (!title) return;
    if (uid) {
      await hass!.callService('todo', 'update_item', { item: uid, rename: title, description: text || null }, { entity_id: NOTES_LIST });
    } else {
      await hass!.callService('todo', 'add_item', { item: title, ...(text ? { description: text } : {}) }, { entity_id: NOTES_LIST });
    }
  }, [hass]);

  const remove = useCallback(async (uid: string) => {
    if (uid === pinnedId) await pin('');
    await hass!.callService('todo', 'remove_item', { item: [uid] }, { entity_id: NOTES_LIST });
  }, [hass, pin, pinnedId]);

  return { notes, pinned, pinnedId, pin, save, remove, ready: exists };
}
