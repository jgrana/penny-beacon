import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent } from '../types';
import { EventSheet } from './EventSheet';
import { artFor, canChange, notesText, placeOf, repeatText, whenOf, withLinks } from './event';

const ev = (e: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'e1', title: 'Garden party', start: '2026-03-14T14:00:00', end: '2026-03-14T17:00:00', allDay: false,
  calendarId: 'calendar.demo', calendarName: 'Demo calendar', color: '#8b5cf6', ...e,
});
const art = (title: string, calendarName = 'Demo') => artFor({ title, calendarName });
const when = (e: Partial<CalendarEvent>, now: string) => { const w = whenOf(ev(e), new Date(now)); return [w.date, w.time.replace(/\u00a0/g, ' '), w.left.replace(/\u00a0/g, ' ')]; };

afterEach(() => { vi.useRealTimers(); });

describe('the picture', () => {
  it('goes by whole words, the most telling first', () => {
    expect(['Birthday dinner', 'Trip to the dentist', 'Teeth cleaning', 'House cleaning', 'Soccer practice', 'Flight to Rome', 'Dr. Example', 'Playdate', 'Team sync', 'Piano lesson', 'Carpet'].map((t) => art(t)))
      .toEqual(['party', 'health', 'health', 'home', 'sport', 'travel', 'health', 'kids', 'meeting', 'show', 'sea']);
  });
  it('looks at the calendar only when the title says nothing', () => {
    expect([art('Robin', 'Dog walks'), art('Lunch', 'Dog walks')]).toEqual(['dog', 'food']);
  });
});

describe('when', () => {
  it('says the day, the hours and how long until then', () => {
    expect(when({}, '2026-03-12T09:00:00')).toEqual(['Saturday, March 14', '2:00 PM – 5:00 PM · 3 hours', 'In 2 days']);
    expect(when({}, '2026-03-13T23:00:00')[2]).toBe('Tomorrow');
    expect(when({}, '2026-03-14T13:35:00')[2]).toBe('In 25 min');
    expect(when({}, '2026-03-14T15:00:00')[2]).toBe('Now, until 5:00 PM');
    expect(when({}, '2026-03-14T17:00:00')[2]).toBe('Over');
  });
  it('an all-day event ends the day before the calendar says', () => {
    const one = { allDay: true, start: '2026-03-14', end: '2026-03-15' };
    expect(when(one, '2026-03-14T20:00:00')).toEqual(['Saturday, March 14', 'All day', 'Today']);
    expect(when(one, '2026-03-15T00:00:00')[2]).toBe('Over');
    expect(when({ ...one, end: '2026-03-17' }, '2026-03-01T08:00:00').slice(0, 2)).toEqual(['Sat, Mar 14 – Mon, Mar 16', 'All day · 3 days']);
  });
  it('over midnight, and without an end', () => {
    expect(when({ start: '2026-03-14T22:00:00', end: '2026-03-15T01:30:00' }, '2026-03-01T08:00:00')).toEqual(['Saturday, March 14', '10:00 PM – 1:30 AM · 3 hours 30 min', 'In 13 days']);
    expect(when({ end: '2026-03-14T14:00:00' }, '2026-03-14T14:00:00')[1]).toBe('2:00 PM');
  });
});

it('repeats, in words', () => {
  expect([repeatText({ rrule: 'FREQ=WEEKLY;BYDAY=TU,TH' }), repeatText({ rrule: 'RRULE:FREQ=WEEKLY;INTERVAL=2' }), repeatText({ repeats: true }), repeatText({ recurrence: 'daily' }), repeatText({ recurrence: 'none' })])
    .toEqual(['Every week on Tue, Thu', 'Every 2 weeks', 'Repeats', 'Every day', null]);
});

it('a place has a name, an address and a map; a call has a link', () => {
  expect(placeOf('Example Garden, 1 Sample St, Springfield, USA')).toMatchObject({ name: 'Example Garden', address: '1 Sample St, Springfield', online: false });
  expect(placeOf('Example Garden & Café')?.url).toBe('https://www.google.com/maps/search/?api=1&query=Example%20Garden%20%26%20Caf%C3%A9');
  expect(placeOf('https://www.example.com/room/1')).toEqual({ name: 'Online', address: 'example.com', url: 'https://www.example.com/room/1', online: true });
  expect([placeOf('  '), placeOf(undefined)]).toEqual([null, null]);
});

it('notes are text, never HTML, and only web addresses become links', () => {
  expect(notesText('Bring <b>cake</b><br>and<ul><li>hats</li></ul><script>x()</script><a href="https://example.com/a">the list</a><a href="javascript:x()"> no</a>'))
    .toBe('Bring cake\nand• hats\n\nthe list https://example.com/a no');
  expect(notesText('5 < 6 & 7 > 2')).toBe('5 < 6 & 7 > 2');
  expect(withLinks('See https://example.com/a. Bye')).toEqual([{ text: 'See ' }, { text: 'example.com/a', url: 'https://example.com/a' }, { text: '. Bye' }]);
});

it('knows when a calendar cannot be changed', () => {
  expect([canChange({}, undefined), canChange({}, 3), canChange({}, 7), canChange({}, 0), canChange({}, 1), canChange({ hasStableId: false }, 7)])
    .toEqual([true, true, true, false, false, false]);
});

describe('the sheet', () => {
  const show = (e: Partial<CalendarEvent> = {}, onEdit: ((x: CalendarEvent) => void) | undefined = vi.fn()) => {
    const onClose = vi.fn();
    const event = ev(e);
    render(<EventSheet event={event} hass={null} photos={{}} onClose={onClose} onEdit={onEdit}
      members={[{ id: 'm', name: 'Robin', avatar: '🦊', color: '#22c55e', role: 'parent', calendar_entity: 'calendar.demo' }]} />);
    return { onClose, onEdit, event };
  };
  it('shows everything and edits only through Edit', () => {
    const { onEdit, onClose, event } = show({ location: 'Example Garden, 1 Sample St', description: 'Bring hats', repeats: true });
    for (const t of ['Garden party', 'Robin', 'Demo calendar', 'Example Garden', '1 Sample St', 'Bring hats', 'Repeats']) expect(screen.getByText(t)).toBeTruthy();
    fireEvent.click(screen.getByText('Garden party'));
    expect(onEdit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Edit'));
    expect(onEdit).toHaveBeenCalledWith(event);
  });
  it('has no Edit where nothing can be changed, and no empty cards', () => {
    show({ hasStableId: false });
    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.queryByText('Notes')).toBeNull();
    expect(screen.queryByText('Show map')).toBeNull();
  });
  it('closes by itself after three untouched minutes', () => {
    vi.useFakeTimers();
    const { onClose } = show();
    act(() => { vi.advanceTimersByTime(170000); });
    fireEvent.touchStart(screen.getByRole('dialog'));
    act(() => { vi.advanceTimersByTime(170000); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(11000); });
    expect(onClose).toHaveBeenCalled();
  });
});
