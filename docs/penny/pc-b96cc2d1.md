# Daily chores in their own row, and to-dos by due date (pc-b96cc2d1, 2027-01-01)

- **Daily chores** is a row of its own between the dinners and the to-dos (`src/penny/DailyChores.tsx`, before: `DogFeeding.tsx`): the
  dog's two meals first, as they were, then every other daily chore that is on today's chart. More than three: the row scrolls sideways.
  A chore for certain people offers only those who haven't done it yet, and is done when all of them have. Weekly and one-time chores stay
  on the Chores screen.
- **To-dos** are grouped on the dashboard and on the To-dos screen alike (`groupTodos` in `todos.ts`): **Today** with what is overdue on
  top, in red; **This week**, the next six days, so it also means something on a Saturday; **Later**; and **Any time** for what has no date.
- The row is 96 px and the to-dos 312 px high (was 352 with the dog's meals inside). The calendar gave up the 78 px.
- The due date is Home Assistant's own field on the to-do. Setting it by voice: penny-view-assist `penny/todo_due.py`.
