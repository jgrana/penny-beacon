# Penny Beacon

The Grana family's fork of [asachs01/beacon](https://github.com/asachs01/beacon)
(MIT). It runs on the wall screen as the Home Assistant app **Penny Beacon**
(slug `penny_beacon`, panel "Penny"). Beacon stays the family's data store
(members, chores, meals, grocery, settings); this fork adds the Penny wall page
as the Dashboard screen and the Penny look.

## Pull requests

For whoever makes a change on a branch, the change-request task included. Where the task's own instructions differ on these points, this
is newer.

- **Leave the version numbers alone** (`penny_beacon/config.yaml`, `manifest.json`). GitHub numbers each merged change, and two open
  changes would clash over it. Only `PENNY_VERSION` in `penny_cards.js` and its entry in `const.py` go up when that file changes. Write notes
  in a new file `docs/penny/<request id>.md` instead of at the end of `PENNY.md`, for the same reason.
- **Show what it looks like.** Changes are approved on the wall, which shows the pictures of a pull request. If the change can be seen,
  open the changed screen with made-up data (fake `hass`, fake names) in a browser of 1080 x 1920, take a PNG of what is new, and look at
  it yourself first. For movement, a GIF of a few seconds: at most 540 pixels wide, 12 frames a second, 4 MB. Three pictures at most.
- Push the pictures, and nothing else, to a branch without history (`git checkout --orphan`) named `claude/preview-<request id>`, and link each
  one right under the first paragraph, on its own line:
  `![What to look at](https://raw.githubusercontent.com/jgrana/<repository>/refs/heads/claude/preview-<request id>/<file>)`.
  The wall shows only addresses like this. File names: letters, digits and dashes. Keep the preview code out of the commit.
- They are public: only made-up data, never a photo of the house, a camera or a real calendar.
- Nothing to see (her voice, something in the background)? Leave pictures out and say in one line how to try it.
- The first paragraph says in one to three sentences what will be different. Open it ready for review, not as a draft.
- Merging installs it: nobody has to update anything by hand after that.
- `penny/changes.py`, `penny/deploy.py`, `src/penny/Approve.tsx`, `.github/` and their tests decide what gets approved. A change request never touches them.

## What's different from upstream

| Change | Where |
|---|---|
| Penny home: clock, alerts, presence, weather, cameras, 5-day calendar, room tiles, per-person lists, now playing. Shown as the Dashboard when Beacon runs inside Home Assistant (setting "Penny home", on by default). Uses the Home Assistant frontend's own `hass` from the parent page, so state is live and service calls run as the signed-in user | `src/penny/` |
| Entities the Penny home shows (rooms, cameras, lists, people) | `src/penny/config.ts` |
| Room sheet: tapping a room tile opens a full dashboard for that room, built from its Home Assistant area (each light with brightness and color, each shade with position, thermostat, fan speed, switches, speakers and TVs with volume, cameras) | `src/penny/RoomSheet.tsx`, `src/penny/room-sheet.css` (room `area` and `sheet_hidden` in `config.ts`) |
| Taps on lights, fans and switches show at once and hold until Home Assistant reports them (8 s at most), on the room tiles and in the room sheet | `src/penny/useTapped.ts` |
| Talking to Penny counts as using the screen: the screen saver leaves (or doesn't start) while she listens, thinks or talks, and its timer starts over after | `pennyBusy` in `src/penny/config.ts`, `src/App.tsx` |
| Loads today + 6 days of events while the Penny home is up | `src/App.tsx` (search "Penny fork") |
| `pennyHome` setting and its toggle in Settings > Appearance | `src/hooks/useSettings.ts`, `src/components/SettingsView.tsx`, `scripts/settings-reference.mjs` |
| Recipes screen (menu item "Recipes", chef hat): the Mealie recipe book with search, category and tag filters, sort, photo grid, and a recipe sheet (ingredients to tick, steps, notes, add ingredients to Grocery, plan for dinner via the HA Mealie integration). Each card and recipe sheet shows how many times it was made and when last ("Made 3 times · last 5 days ago", "planned tomorrow"), counted from the meal plan: each different day up to today the recipe was planned counts once, so there is nothing extra to tap; "Recently made" sorts by the same date. With penny-view-assist's `view_assist.penny_recipes` (2026.7.0-penny.34+), the sheet checks each ingredient against the pantry (Grocy): staples in stock show "in pantry", items already on Grocery show "on Grocery", both start ticked, and "Add ingredients to Grocery" adds the rest under grocery names ("Olive oil", amount and recipe in the description). "Our notes" can be added, changed and removed on the sheet (written to Mealie through the same service); a `penny_open` event with view `refresh_recipe` reloads an open sheet after Penny changes a note by voice. "Shop for this week" on the Meals screen also goes through the service. Without it everything works as before. Server routes `/api/penny/*` read Mealie with the app's Mealie URL and token, read only, and proxy the photos | `src/penny/RecipesView.tsx`, `src/penny/recipes.css`, `lib/penny-recipes.cjs`, `server.cjs` (search "Penny fork"), `src/display/hidden-tabs.ts`, `src/components/Sidebar.tsx`, `nav.recipes` in `src/i18n/translations/*` |
| Meal plan screen on Mealie's meal plan (the one Penny uses by voice): a week of days with breakfast, lunch and dinner, photo cards, a picker with suggested meals (not planned this week, not made in 2 weeks, best rated first), search, all recipes and quick notes (Leftovers, Eating out); tap a meal for the recipe with Swap and Remove; Shop for this week adds the week's ingredients to Grocery without duplicates. Server: `/api/penny/meal-plan` GET/POST/DELETE, which clears Beacon's Mealie cache. Upstream MealsView is still used outside Home Assistant | `src/penny/PennyMealsView.tsx`, `src/penny/meals.css`, `lib/penny-recipes.cjs`, `server.cjs`, `src/App.tsx` |
| Home Assistant can steer the wall: event `penny_open` (`view`, `recipe`, `browser_id`) switches screens and opens a recipe sheet; penny-ai's `script.penny_show_recipe` uses it, so "show me the cashew chicken" opens the same recipe sheet as the Recipes screen | `src/penny/useParentHass.ts` (`usePennyOpen`), `src/App.tsx`, `src/penny/RecipesView.tsx` |
| "Penny" theme (dark navy) | `src/styles/themes/penny.ts` |
| Screen saver mode **Floating polaroids** (`polaroids`): the Photos sources (Google Photos shared albums, the photo folder, HA media) drift up the wall as polaroids at a few depths, each with its date and town handwritten on the strip, under a large clock and date. Photos are shrunk to 560 px thumbnails in the browser so the Pi never holds several 2560 px pictures. Falls back to the plain clock with no photos | `src/penny/PolaroidScreenSaver.tsx`, `src/penny/polaroids.css`, `src/components/ScreenSaver.tsx`, `src/display/screen-saver-mode.ts`, `SettingsView.tsx`, `useSettings.ts`, `lib/runtime-config.cjs`, `screenSaverModePolaroids` in `src/i18n/translations/*`, `penny_beacon/config.yaml` |
| Date and place of each Google Photos picture: the album cache keeps the capture time (EXIF, else the time Google lists with its UTC offset) and the town nearest the photo's GPS, named offline from GeoNames towns of 1,000+ people (CC BY 4.0) so no position leaves the Pi. When Google has stripped the GPS from the files, the position comes from the shared album's own photo info (fetched in the background after each refresh). Served as `date`/`place` on `/beacon-api/google-photos/photos`. Rebuild the town list with `node scripts/penny-build-places.mjs cities1000.txt` | `lib/penny-exif.cjs`, `lib/penny-places.cjs`, `lib/penny-places.tsv.gz`, `lib/google-photos-cache.cjs` (`photoMeta`), `lib/google-photos-album.cjs` (`parseItem`), `src/api/photos.ts`, `src/types/photos.ts` |
| Inside Home Assistant the side menu is a drawer: the Penny whale button (top left) opens it; a pick, a tap outside or 30 s idle closes it. The whale replaces the Beacon logo | `src/penny/PennyMenuButton.tsx`, `src/penny/penny-menu.css`, `src/App.tsx`, `src/components/Sidebar.tsx` |
| Our app manifest, image `ghcr.io/jgrana/penny-beacon`, aarch64 only | `penny_beacon/config.yaml` |
| Image build: `.github/workflows/penny-build.yml` (root build context, `.dockerignore`). Upstream's workflows are deleted here | `.github/` |
| Store name | `repository.yaml` |

Upstream's `beacon/` folder (its add-on copy of the sources) is left exactly
as upstream ships it and is **not** synced with our changes. It still shows up
as a "Beacon" app in this repository's store; don't install that one.

## Versions

`penny_beacon/config.yaml` `version` is `<upstream version>-penny.<n>`, for
example `1.74.0-penny.1`. `n` goes up with every change of ours (GitHub does it if the change didn't); reset it to 1 when
merging a new upstream release. Every push to `main` that touches app files
builds and pushes the image for that version, then Home Assistant offers the
update.

## Pulling in upstream changes

```bash
git remote add upstream https://github.com/asachs01/beacon   # once
git fetch upstream
git log --oneline main..upstream/main      # what's new
git merge upstream/main                    # or cherry-pick single fixes
```

Conflicts to expect:

- `.github/workflows/*` that upstream changed: keep them deleted (`git rm`).
- `src/App.tsx`, `src/components/Sidebar.tsx`, `src/hooks/useSettings.ts`, `src/hooks/useTheme.ts`, `SettingsView.tsx`,
  `scripts/settings-reference.mjs`: re-apply the small "Penny fork" blocks.
- `src/components/ScreenSaver.tsx`, `src/display/screen-saver-mode.ts`, `lib/google-photos-*.cjs`, `src/api/photos.ts`,
  `lib/runtime-config.cjs`: the polaroid screen saver's "Penny fork" lines.

Then `npx tsc --noEmit && npx vitest run src/penny && npm run build`, bump
`penny_beacon/config.yaml` to `<new upstream version>-penny.1`, push.

Before updating the app on the wall, back up Beacon's data (Home Assistant
backup of the app) and save `beacon-dashboard-layout`, `beacon-settings`,
`beacon_family_members`.

A weekly scheduled task reviews upstream's new commits and sorts them into
pull in / skip / needs John's call.

## penny.11 (2026-12-21)

- Beacon's own now-playing bar is hidden on the Penny home (it has its own Now Playing card); in drawer
  mode it spans the full width elsewhere. Before, it squeezed into the empty 52px column and pushed the
  page up by 240px whenever anything played.
- White noise a speaker plays on its own ("Hey Google, play white noise", app "Relaxing Sounds") counts as
  on for the Nursery tile and the header alert (`white_noise_player`, `playsWhiteNoise()` in `config.ts`).
  Tapping it then stops that speaker rather than starting Penny's track on top.

## penny.12 (2026-12-21)

- **Pantry** menu item (`src/penny/PantryView.tsx`, `pantry.css`): the staples kept in Grocy, read from
  `sensor.penny_pantry` (penny-view-assist `penny/pantry.py`). Low staples first, then by group; − marks one used,
  + one bought, through `view_assist.penny_pantry` (which also adds low staples to Grocery and ticks bought ones off).
  `penny_open` with view `pantry` opens it. Labels in all 9 languages; `hidden-tabs` and Sidebar tests updated.
- Family photos: John's and Steph's Home Assistant person pictures replace the emoji avatars on the Penny home
  (people, task cards, calendar legend), falling back to the emoji.
- Week calendar legend: whose color is whose, plus the striped "Busy (work)" blocks.
- Room tiles: camera buttons on Living Room, Kitchen and Hallway (the elevator); the Front Door tile is replaced by
  Roof with both roof cameras (`camera_name`, `more_cameras` in `config.ts`).

## penny.13 (2026-12-21)

- Room sheets are only as tall as their content (max: the old full height, then they scroll).

## penny.14 (2026-12-21)

- New screen saver mode **Floating polaroids** (Settings > Display > Screen Saver Mode, or app option
  `screen_saver_mode: polaroids`). Photos float up the wall as polaroids with the date and town written in
  pen (Caveat font, bundled), the time and date in the middle in a dark panel that moves a little every
  minute. Near polaroids move faster than far ones. At most 7 on screen, a new one every 7 s.
- Google Photos albums now carry each photo's date and town. Towns need GPS in the photos: Google removes
  it from link-shared photos when "Hide photo location data" is on in Google Photos sharing settings.
  Without GPS the polaroid shows only the date.

## penny.15 (2026-12-21)

- Room sheets sit in the middle of the screen instead of at the bottom.
- `penny_open` with view `refresh_calendar` re-reads the calendar at once (penny-ai `script.penny_calendar_add` fires it after adding an event). The listener now always calls the latest handler.

## penny.17 (2026-12-21)

- Polaroid towns: Google strips GPS from the downloaded photos, so after each album refresh the server asks the
  shared album's own photo info (unofficial `fDcn4b` call, the one behind the Info panel; works when the album
  shares location) where each photo was taken, turns the position into "Town, ST" with the offline town list,
  and saves towns in batches of 50 in the background (two at a time, about 7 minutes for 2,000 photos the first
  time, then only new photos; a photo with no location is asked again after 30 days; stops after 5 failures in
  a row). `lib/google-photos-album.cjs` (`buildPhotoInfoRequest`, `parsePhotoInfo`), `lib/google-photos-cache.cjs`.
- More polaroids and more motion: up to 13 on screen, a new one every 3.8 s, 9 already on their way when the
  saver opens, six columns used evenly, smaller and darker far cards. Each card sways side to side and leans into
  the swing on a 32-keyframe path at a steady climb.
- Smoother: photos decode off the main thread (`createImageBitmap` with resize, falling back to `Image`), the
  clock ticks in its own component instead of re-rendering every card each second, and it moves with a transform
  instead of `left`/`top`.

## penny.19 (2026-12-21)

- Polaroid stutter on the wall: measured on the Pi, each new card froze the animation for 130-340 ms, and the
  cause was decoding the 2560 px photo (about 300 ms in the wall's WebKit, on the main thread; turning off the
  shadow or hiding the photos changed nothing). The album cache now also keeps an 800 px copy of each photo
  (`thumbs/` next to the photos, fetched once with `=w800`, served at `/beacon-api/google-photos/thumb/...`,
  listed as `thumb`). The polaroids decode that copy before the card appears and crop it with CSS
  (`object-position: 50% 30%`). Photos without a copy (photo folder, HA media) keep the canvas shrink. The
  `createImageBitmap` path from penny.17 is gone: it was no faster on the Pi.

## Dinner strip (2026-12-21)

- `src/penny/DinnerStrip.tsx` + `dinner-strip.css`: the next seven dinners (from tonight) between the calendar and the
  rooms, from the same Mealie plan as the Meals screen. Tap a dinner for its recipe (Swap, Remove), an empty day for the
  picker (`MealPicker`, now exported from `PennyMealsView.tsx`). `penny_open` with view `refresh_meals` reloads it at once.
- Room for it: the calendar legend moved into the calendar's top row, and the humidity / wind / UV / clouds chips are only
  on the Weather screen now (inside temperature is on the Hallway tile).


## penny.22 (2026-12-21)

- New Penny drawing (`src/penny/penny-whale.svg`), a still copy of the one built by `penny/whale/build_whale.py` in
  penny-view-assist. The water spout is hidden in it.

## Notes (penny.23, 2026-12-21)

- Menu item **Notes** (`src/penny/NotesView.tsx`, `notes.css`, `useNotes.ts`): long-lasting family notes. Each is an item on the
  Home Assistant to-do list `todo.notes` (summary = title, description = text), read live with `todo/item/subscribe`.
- One note sticks to the dashboard, between the clock and the family: its uid is in `input_text.penny_pinned_note`. Alerts
  (doorbell, timers, white noise) show above it and shorten it; the title always stays. Tapping it opens Notes.
- `penny_open` with view `notes` opens the screen. Labels in all 9 languages; `hidden-tabs` and Sidebar tests updated.

## Dialog colors (penny.24, 2026-12-21)

- Themes can set `textMuted` (used for `--text-muted` and `--text-light`); Penny does, so small labels in Beacon's own
  screens and dialogs are blue gray instead of a hard-to-read neutral gray. `useTheme` also sets `color-scheme`, so
  date and time pickers are light on dark. Penny's popups themselves are colored in penny-view-assist `penny_cards.js`.

## penny.25 (2026-12-21)

- Recipe photos show in the Recipes list and the meal picker. They always loaded, but the wall's WebKitGTK gave the
  `aspect-ratio` box inside the flex-column card no size (Chrome is fine, so the local preview never showed it). Give
  `aspect-ratio` boxes an explicit `width`, and check layouts on the wall itself, not only in Chrome.

## Dashboard layout (penny.26, 2026-12-21)

- The header's middle is only for activity again (doorbell, timers, white noise, offline devices, three at most).
- Bottom board (`src/penny/TodoPanel.tsx`, `todos.ts`): one shared to-do list from John's, Steph's and the Family list, each
  item with its person's face. Due items come first. Tapping a name filters for 2 minutes; the list scrolls. Beside it the
  stuck note, with groceries under it. When there is nothing to buy, the note gets the room.
- Calendar pages (`useSwipe.ts`, `pennyPageRange`): swipe or arrows move five days; "Back to today" or 2 minutes untouched
  returns. The page number lives in `App.tsx`, which loads the page on screen and its neighbours. The legend shows faces only.
- Cameras, dinners and rooms are a little shorter to make room.

## Rooms along the bottom, roomier layout (penny.28, 2026-12-21)

- Rooms are one row near the bottom: the bulb switches the main light, the rest of the tile opens the room sheet
  (shades, fan, white noise, cameras). The corner shows that white noise or a fan is on.
- Now playing is the very last row, under the rooms, and always there (penny.29: John likes it at the bottom, and the room
  buttons must not move when music starts). `.ph-wall` is a flex column with fixed row heights and a flexible calendar.
- Beacon's floating voice/command button is hidden on the Penny home only (`App.tsx`).
- Dinners: the recipe popup has Swap, Eating out and Clear; the picker starts with Leftovers, Eating out, Takeout, Pizza
  night (and Clear when the day has a dinner). Eating out and Clear apply to the whole evening, sides included.

## Thermostat on the home screen (penny.30, 2026-12-21)

- `src/penny/Thermostat.tsx`, beside Now playing in the bottom row: inside temperature, what it is doing, minus and plus.
  Quick taps add up and go out as one `climate.set_temperature` after 0.9 s, because Nest limits calls. In heat and cool
  mode both numbers move together. Tapping the temperature opens the Hallway sheet (modes, and now Eco).
- The room with a `climate` in `config.ts` is the one shown.

## Research and What's new (penny.32, 2026-12-22)

- Menu **Research** (`src/penny/ResearchView.tsx`, `report.ts`): what Penny is researching now, past research, and the
  write-up with its sources. Reports are a small part of Markdown turned into React text, never HTML. Penny opens a finished
  one with `penny_open` {view: research, id, auto: true}; with `auto` the wall returns to the dashboard after 10 minutes untouched.
- Reports show up to six photos, each from a page Penny used (`image` on its source, the page's own sharing photo, loaded
  from that site by the wall). Photos that don't load are left out. penny.38, needs penny-view-assist penny.49.
- Menu **What's new** (`src/penny/WhatsNewView.tsx`): voice change requests with their state, and the changelog from GitHub,
  marked "Not installed yet" where Home Assistant's update entities show an older version.
- Dashboard activity pills: research running or ready to read, change requests in progress or waiting for John.
- Data: services `view_assist.penny_research` and `view_assist.penny_change` (action `log`), sensors `sensor.penny_research`
  and `sensor.penny_changes` (penny-view-assist 2026.7.0-penny.37). `useResearch.ts` holds the calls.

## Whose to-do is it (penny.33, 2026-12-22)

Tapping the face on a to-do opens "Whose is it?"; choosing someone moves the item to their list (`move` in `todos.ts`: added
there first, then removed here, with its due date and notes). Tapping the words still ticks it off.

## Dog walks once (penny.34, 2026-12-22)

penny-view-assist also copies the dog walks to a shared calendar for phones (`penny/walks_copy.py` there).
`src/hooks/useCalendarEvents.ts` skips events whose description says "Added by Penny from Sniffr", so a walk shows once.

## Memory (penny.35, 2026-12-22)

- Menu **Memory** (`src/penny/MemoryView.tsx`, `memory.ts`): what Penny remembers about the family, by subject, with who said
  it and when. Tap to correct or forget, Add, and undo for any recent change. Data: service `view_assist.penny_memory`, sensor
  `sensor.penny_memory` (penny-view-assist 2026.7.0-penny.45). Opens with `penny_open` {view: memory}.
- `backup_exclude` in `penny_beacon/config.yaml`: the screen saver's photo copies stay out of Home Assistant's backups.

## Room tiles: two buttons (penny.40 and .41, 2026-12-24)

- The rooms are two rows of four. Each has two buttons side by side: the light with the room's name, and a raised blue one that
  opens the room sheet. It says what it does ("Controls ›", or "Shades ›" / "Fan ›" when there is one kind of thing), with an icon
  for each kind in the room besides lights, coloured when open, on or playing. Icons alone (penny.40) didn't look tappable.
- `roomExtras` in `RoomSheet.tsx` makes that list from the same `roomEntities` the sheet uses, so a new device assigned to a
  room's area shows by itself. In a room with a TV the speakers are part of the TV icon. The rows are 196 px high (was 116); the
  calendar gave up the difference.

## UX audit (penny.42 and .43, 2026-12-24)

Shared by every screen: `src/penny/wall.tsx` and `wall.css` (class `beacon-main--<screen>` on the page).

- **Home button** at the bottom left of every screen, beside what's playing. The bar used to stretch over a third of the page
  (two auto grid rows). The wall goes back to the dashboard after four untouched minutes, except from recipes, music, photos,
  timer, settings and research.
- **Calendar**: events were placed at a fixed 72 px an hour while the grid used `--hour-height` (64 px here), so they showed up
  to an hour and a half late. They now use the same variable. Full width, taller hours, bigger text.
- **Calendar changes by voice** show at once: `script.penny_calendar_change` fires `penny_open` {view: refresh_calendar} like
  `penny_calendar_add` did, and `useCalendarEvents` reads all calendars at the same time.
- **Lists and Tasks** show the family's own Home Assistant lists as four buttons (`pinnedLists`), not Beacon's empty built-in ones.
- **Recipes** keep the screen saver away while one is open (90 minutes after the last touch at most).
- Beacon's desk-sized screens are enlarged on the wall with `zoom`; the event form too, and it no longer opens the keyboard for an
  existing event. Weather opens on today's hours and shows pressure in its own unit.

## Joy (penny.44, 2026-12-24)

- `src/penny/delight.ts` decides (tricks, outfits, special minutes), `DelightLayer.tsx` draws, `delight.css` moves. Silent, never
  touchable, one at a time, never over an intercom call. Only transform and opacity are animated. `playDelight('swim')` from anywhere.
- **Penny on the menu button is alive** (7 seconds awake, 40 resting) and dresses for the day: holiday hats, a party hat when an event
  today is a birthday, nightcap at night, umbrella, woolly hat or sunglasses for the weather. `delight-whale.ts` and `.css` are
  generated from penny-view-assist `penny/whale/build_whale.py`; the holiday hats are only here.
- **By itself**, on the wall's dashboard from 7 AM to 9 PM: she peeks up on the hour and swims by at noon; the sleigh flies on
  Christmas Eve from 4 PM.
- **Small touches**: a leap when the last to-do is ticked, screens slide in, lamps warm up, bars on the album art while music plays,
  rain drips from the rain icon.
- **Easter eggs**: five quick taps on Penny, three on the clock, one on the dog's face in the calendar, one on the album art while it
  plays, 11:11, 3:14 PM.
- **By voice**: event `penny_open` {view: trick, id, emoji}, sent by `script.penny_trick` (penny-ai `ha/penny_tricks.yaml`).

## Timer, Music and Weather screens (penny.45 and .46, 2026-12-24)

They replace Beacon's own when Penny's home is on (`TimerScreen.tsx`, `MusicScreen.tsx`, `WeatherScreen.tsx`; logic without React in
`screens.ts`, tests in `screens.test.tsx`). Designed from three Photodump concepts.

- **Timer**: Penny's own timers (`view_assist.set_timer`, `sensor.kitchen` attribute `timers`), so voice timers show here and these
  ring like hers. A running timer at the top of the dashboard opens the same rings in a panel (`TimerSheet`). No pause: View Assist has none. Adding time sets the new timer before it cancels the old one.
- **Music**: Music Assistant's speakers (`music_players` in `config.ts`), one stream at a time: tapping a speaker moves the music
  (`transfer_queue`). The tiles find Spotify's own playlists by name (ids starting `37i9dQZF1D`), kept a week in the browser.
- **Weather**: met.no gives inches of rain, not a chance of rain, so the bars are inches. The sentence is `weatherLine`.
- **Lists** is groceries, **Tasks** the three to-do lists. **Chores** shows the whole family two by two with their photos.

## Links in research (penny.47, 2026-12-24)

Sources, photos and source numbers in a report are links (`WebLink` in `web.tsx`, http and https only). The wall needs Penny Kiosk
1.3.2-penny.6, which opens them over Penny with a way back. `useBackForPopups` and every `penny_open` that opens a screen close the
page again. `useWallHold` tells the kiosk when somebody is using the wall, so its 10-minute reload waits.

## Plex (penny.48, 2026-12-24)

Menu **Plex** (`PlexScreen.tsx`, words in `plex.ts`): keep watching, favorites (shared by the family, kept in Home Assistant), new
arrivals, whole libraries with sort, genre and "not seen yet", search. A film or series opens in a sheet; play turns the living
room TV on and plays it there (not in the TV's Plex app), with pause, 30 seconds back or forward and stop. All through `view_assist.penny_plex` (penny-view-assist 2026.7.0-penny.57), progress in
`sensor.penny_plex`. Pictures have signed addresses and are made small by the Plex server.

## No title bar on the wall (penny.49, 2026-12-24)

`useNoTitleBar` (`web.tsx`) hides Home Assistant's own bar around this page on the wall's browser. Computers and phones keep it.

Penny plays the file itself, never a converted one (the server is slow at that), so a film the TV may not play, or not with sound, says so
before you press play (`tv_note`, penny.51).

## Light colors (penny.52, 2026-12-29)

Lights in a room sheet that can change color have a palette button: four whites, ten colors and a rainbow slider
(`LightColor.tsx`). "Color all" beside the Lights heading sets the whole room through its group. Picking a color turns the light on.
It goes by `supported_color_modes`, so every Hue bulb gets it by itself, white-only ones get the whites, and plain dimmers nothing.

## Requests on the Plex screen (2026-12-31)

`PlexRequests.tsx`, through `view_assist.penny_seerr` (Home Assistant's Seerr integration). The tab **Requests** shows what was asked for and how far
it is; a search on the Plex screen also lists what isn't on Plex yet, one more tap requests it. A series asks for season 1 or all. Posters come from
image.tmdb.org. Without the integration the search shows only Plex, and the tab says how to connect it.

## Camera tiles without a blink (2026-12-30)

The picture before stays under the new one (`under` in `Cameras.tsx`): WebKitGTK fires `load` before it can paint, and with a new picture every
four seconds that moment showed as a flicker.

## Draw (2026-12-30; replaces Kids mode of penny.53)

Menu **Draw** (`Draw.tsx`, `drawing.ts`, `draw.css`, server `lib/penny-drawings.cjs`): paper, eleven crayons that can be switched to markers, three sizes, eraser, 16 stamps,
undo, new sheet, and the whale for a trick. **My drawings** has everything that was drawn.

- **Touch, not pointer events.** The wall's browser (WebKitGTK) gives pointer events for a finger only once it is lifted, or cancels them, so Kids mode
  drew nothing and its "hold for three seconds" way out never opened. `drawing.ts` listens to `touchstart`/`touchmove` itself and cancels them, `touchcancel`
  ends a line like `touchend`, and the mouse is only for computers. Never build anything for the wall that needs holding a finger down.
- `useSteadyTouch` (`web.tsx`) turns off zooming with two fingers and the browser's menu on a resting finger, on every screen of the wall and in
  Home Assistant around it. Web pages opened from Research get the same from penny-kiosk.
- **Nothing keeps you in.** One tap on Done leaves. Drawings save themselves two seconds after the last line and when leaving, so a stray tap
  costs nothing; coming back within half an hour goes on with the same sheet. The dashboard comes back after ten untouched minutes.
- **Lag** (measured on the wall, 2026-12-31): drawing a piece of line takes under 1 ms, but any change on the screen costs a repaint of the whole
  screen, about 32 ms, however small the canvas is. So the end of each line is drawn on a second canvas on top, up to where the finger will be 32 ms
  later (`ahead`, at most 70 px), and wiped with the next move.
- Buttons answer when the finger lands (`Tap`), because small children slide and let go late. The click a browser sends afterwards is ignored (`isGhost`).
  Buttons that open another screen wait for the click, or it would land on whatever comes up.
- Files: `/data/drawings/<id>.jpg` (about 100 KB each, in the backups), routes under `/api/penny/drawings`. At 200 it asks to throw some away and never
  removes one by itself. "Draw on a copy" leaves the first drawing as it was. Throwing away asks first.
- `penny_open` {view: draw} opens it (`kids` still works).
- The kiosk's shortcuts for two and three fingers are off since 2026-12-30 (penny-kiosk `gestures`); only the top right corner still opens the keyboard.

## Approving changes on the wall, and livelier cameras (penny.54, 2026-12-30)

- **What's new** shows pull requests that wait for a yes (`Approve.tsx`): what they do, a picture, whether the tests passed, and
  "Merge and install" behind a PIN. Home Assistant checks the PIN and does the merging (penny-view-assist `penny/deploy.py`,
  `view_assist/penny_deploy`). Requests that were turned down are no longer listed.
- **A page for each parent** (`PersonView.tsx`, `person.ts`, 2027-01-02), opened with their face at the top right of the dashboard: today and the next six
  days (their own calendar and the shared one; work only as "Work"), their to-dos, reminders, and cards they pick under "What to show", kept in Beacon's
  data `penny_people` by member id. Somebody whose work calendar isn't among their calendars in Settings has no work on their page either.
- **Calendar blocks never lie on each other** (`day-layout.ts`, 2027-01-01): short events are drawn taller than they last, so lanes go by the drawn
  pixels, not by time; a short "Busy" keeps its true height without the word. Tested with random days.
- **To-dos screen** (`TodoScreen.tsx`, 2027-01-01) instead of Beacon's Tasks view: everybody's lists in one, grouped by due date, filter by person,
  Undo after a tick, add and change (words, person, day), and what was finished in the last two weeks. The title of the to-dos on the dashboard opens it.
- **Update available** (`Update.tsx`, 2026-12-31): a banner under the clock while an update waits, and a row at the top of Settings > General
  (`UpdateSettings` in `SettingsView.tsx`). Both open a window that says what is new and what is going on right now; **Install now** doesn't wait
  for a quiet moment (`view_assist/penny_deploy` `latest` and `install`). No PIN, because only what is merged and tested can be installed.
- What is merged installs itself. Before it does, Home Assistant fires `penny_deploy` {status: ask}, and a wall in use answers "hold" (`web.tsx`).
- **Version numbers**: a change without one gets the next number from `.github/workflows/penny-build.yml`, after its image is built. So a pull
  request leaves `penny_beacon/config.yaml` alone.
- **Pictures in pull requests** come from a branch `claude/preview-<request id>`, linked in the text as raw.githubusercontent.com addresses.
  Only made-up data in them: this repository is public.
- **Cameras** (`Cameras.tsx`): from a touch until two minutes after the last one, the Nest tiles follow the video, a new picture about
  every 4 seconds, and the front door every 15. Otherwise every 2 minutes, at night every 10. Google allows about 100 commands an hour for each camera
  and every snapshot costs two, so a faster rate only works by keeping one stream open.
