# Draw: pencils, edit and copy, steadier lines (pc-f0ca912c, 2026-12-31)

Newer than what `PENNY.md` says under "Draw" where the two differ.

- **New drawing** is at the top right, beside My drawings. On a phone only its picture shows.
- **Crayons, markers and pencils** each have a button (`Paper.pen`). A pencil draws a third of the picked size, with more grain.
- **My drawings**: "Edit" goes on with the drawing itself and saves in its place, only once something was drawn. "Make a copy" puts the
  same picture in the list again (`POST /api/penny/drawings/<id>` with `{copy: <other id>}`, the server copies the file). Together they replace
  "Draw on a copy".
- **How the line follows the finger** (`drawing.ts`):
  - The tip is drawn ahead of the finger from its speed. That speed was measured when a reading was handled, but readings wait while the screen
    is painted and then come all at once, so it was often far too high or low. It now uses the time of the touch itself (`timeStamp`).
  - A finger that rests (70 ms without news) or slows down gets its tip back; it used to stay ahead until the finger moved again.
  - The "1 euro filter" (`follow`; Casiez, Roussel and Vogel, 2012, gery.casiez.net/1euro) steadies slow lines and lets fast ones through.
    Too shaky when slow: lower the 3. Behind when fast: raise the 0.05. Its speed has no direction, or sharp corners would get round.
  - The tip is drawn once per painted frame, not for every reading.
  - Looked at and left out: `getCoalescedEvents` and `getPredictedEvents` belong to pointer events, which don't work for a finger on the wall.
- Simulated with readings every 8 ms that arrive in bunches of four, noise of 3 px: the tip was off by 27 px (root mean square) at 1000 px a
  second and is now off by 4.5; at 300 px a second 10 and now 3. Not measured on the wall itself.
