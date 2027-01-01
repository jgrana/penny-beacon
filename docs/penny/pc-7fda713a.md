# The dog's meals on the dashboard, and to-dos on the leaderboard (pc-7fda713a, 2027-01-01)

- **Morning** and **Night** on top of the to-dos (`src/penny/DogFeeding.tsx`): yellow until the dog is fed, then green with the time and the
  face of whoever did it. A tap asks "Who fed the dog?"; a tap on a green one can take it back. The board is 52 px taller, the calendar that much shorter.
- They are ordinary daily Beacon chores without a fixed person, worth no money, so they start over at Beacon's daily reset time. Each is made the
  first time its button is tapped, with a fixed id (`penny-feed-dog-morning`, `-night`). A daily chore that already says feed, dog (or the dog's
  name) and morning or night is used instead. "Someone else" marks the meal done and gives nobody a point.
- **Leaderboard**: finished to-dos count (`src/penny/scores.ts`), read from the Home Assistant lists when it opens. A to-do counts for the person whose list
  it was on, the day it was ticked; the shared list counts for Family, groceries don't count. Nothing extra is stored: a to-do deleted from
  its list stops counting.
- The ranking goes by how many things somebody did, and only then by money. Outside Home Assistant it is as it was upstream.
- The leaderboard used to know only what was done before the page loaded. It now reads the chores again each time it opens.
