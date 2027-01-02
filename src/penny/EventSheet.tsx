/**
 * Penny fork: what a tap on a calendar event opens, on the dashboard and on the Calendar screen. Everything the calendar knows,
 * to read from across the kitchen; changing it is behind Edit. Designed from Photodump concepts, as are the pictures in event-art/.
 */
import { useEffect, useState } from 'react';
import { CalendarClock, ExternalLink, Map as MapIcon, MapPin, NotebookText, Pencil, Repeat, Video, X } from 'lucide-react';
import type { CalendarEvent } from '../types';
import type { FamilyMember } from '../types/family';
import { avatarPhoto } from './child';
import { artFor, canChange, notesText, placeOf, repeatText, whenOf, withLinks, type Art } from './event';
import { Face, hexA } from './PennyHome';
import type { Hass } from './useParentHass';
import { WebLink } from './web';
import './event-sheet.css';

const PICTURES = import.meta.glob<string>('./event-art/*.jpg', { eager: true, query: '?url', import: 'default' });
const picture = (art: Art) => PICTURES[`./event-art/${art}.jpg`];

const IDLE_MS = 3 * 60000;

export function EventSheet({ event, hass, members, photos, onClose, onEdit }: {
  event: CalendarEvent;
  hass: Hass | null;
  members: FamilyMember[];
  /** Home Assistant's pictures of people, by name. */
  photos: Record<string, string>;
  onClose: () => void;
  /** Left out for guests, who may look but not change. */
  onEdit?: (event: CalendarEvent) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    let timer = window.setTimeout(onClose, IDLE_MS);
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(onClose, IDLE_MS); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', poke, true);
    window.addEventListener('touchstart', poke, true);
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', poke, true);
      window.removeEventListener('touchstart', poke, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const who = members.find((m) => m.calendar_entity === event.calendarId)
    ?? members.find((m) => m.additional_calendar_entities?.includes(event.calendarId));
  const color = who?.color || event.color;
  const when = whenOf(event, now);
  const repeats = repeatText(event);
  const place = placeOf(event.location);
  const notes = notesText(event.description);
  const title = event.title || 'Untitled event';
  const changeable = canChange(event, hass?.states[event.calendarId]?.attributes.supported_features);

  return (
    <div className="es-backdrop" onClick={onClose}>
      <div className="es-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="es-hero">
          <img src={picture(artFor(event))} alt="" />
          <button type="button" className="es-x" onClick={onClose} aria-label="Close"><X size={34} /></button>
        </div>
        <div className="es-body">
          <div className="es-who" style={{ backgroundColor: hexA(color, 0.28), borderColor: color }}>
            {who && <i style={{ borderColor: color }}><Face photo={photos[who.name] || avatarPhoto(who)} fallback={avatarPhoto(who) ? who.name[0] : who.avatar || who.name[0]} /></i>}
            {who && <b>{who.name}</b>}
            {event.calendarName && event.calendarName !== who?.name && <span>{event.calendarName}</span>}
          </div>
          <h2 className={title.length > 44 ? 'long' : ''}>{title}</h2>

          <div className="es-when">
            <div className="es-day" aria-hidden="true">
              <small>{when.start.toLocaleDateString('en-US', { weekday: 'short' })}</small>
              <b>{when.start.getDate()}</b>
            </div>
            <div className="es-time">
              <b>{when.date}</b>
              <span>{when.time}</span>
              <div className="es-chips">
                <em className={when.state}><CalendarClock size={24} />{when.left}</em>
                {repeats && <em><Repeat size={24} />{repeats}</em>}
              </div>
            </div>
          </div>

          {place && (
            <div className="es-card">
              <i>{place.online ? <Video size={36} /> : <MapPin size={36} />}</i>
              <div className="es-text"><b>{place.name}</b>{place.address && <span>{place.address}</span>}</div>
              <WebLink url={place.url} className="es-go">
                {place.online ? <><ExternalLink size={26} />Open link</> : <><MapIcon size={26} />Show map</>}
              </WebLink>
            </div>
          )}

          {notes && (
            <div className="es-card notes">
              <i><NotebookText size={36} /></i>
              <div className="es-text">
                <b>Notes</b>
                <p>{withLinks(notes).map((t, n) => (t.url ? <WebLink key={n} url={t.url}>{t.text}</WebLink> : <span key={n}>{t.text}</span>))}</p>
              </div>
            </div>
          )}
        </div>
        <div className="es-foot">
          {onEdit && changeable && <button type="button" className="es-edit" onClick={() => onEdit(event)}><Pencil size={30} />Edit</button>}
          {onEdit && !changeable && <p>This one can only be changed where it comes from.</p>}
          <button type="button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
