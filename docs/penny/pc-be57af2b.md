# Event sheet: tap an event to read it, Edit to change it (pc-be57af2b, 2027-01-02)

- A tap on an event, on the dashboard or the Calendar screen (week and month), opens `src/penny/EventSheet.tsx` (words in `event.ts`, no React):
  picture, whose it is, day and hours, how long until then, repeats, place, notes. **Edit** opens Beacon's form as before. Outside Home Assistant
  nothing changed: the week has its small popover, the month goes to the form.
- **Pictures**: `src/penny/event-art/`, twelve of them, made with Photodump like the design. `ART` in `event.ts` picks one by whole words in the
  title, then in the calendar's name; the sea is for everything else. Order matters. To replace one, keep the name and 768 x 370 or a larger
  size of the same shape.
- **Place**: text from the calendar. "Show map" opens Google Maps over Penny; the address goes to Google only with that tap. A web address becomes "Open link".
- **Notes**: Google's HTML is turned into text, never shown as HTML.
- **No Edit** for guests, for events without a real id, and for calendars that say they allow no changes (`supported_features`).
- Editing used to drop the place, because most calendars are changed by deleting the event and adding it again. `App.tsx` now passes it on.
  Moving an event by dragging it in the week still drops it.
- Closes after three untouched minutes, and when another screen opens.
