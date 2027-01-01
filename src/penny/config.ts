/**
 * Penny home: which Home Assistant entities the wall shows.
 * Family members (names, colours, emoji, calendars) come from Beacon itself.
 */
export interface PennyCamera {
  name: string;
  /** go2rtc stream name (Nest cameras, snapshot via the local go2rtc API). */
  stream?: string;
  /** Home Assistant camera entity (front door intercom, via camera_proxy). */
  entity?: string;
  door?: boolean;
}

export interface PennyRoom {
  name: string;
  /** Home Assistant area: its devices fill the room sheet that opens when the tile is tapped. */
  area?: string;
  light?: string;
  cover?: string;
  fan?: string;
  noise?: string;
  lock?: string;
  temp?: string;
  humidity?: string;
  climate?: string;
  /** More entities for the room sheet that have no area (or another one). */
  extra?: string[];
  /** go2rtc stream for a camera button on the tile. */
  camera?: string;
  /** Title of that camera's popup (defaults to the room name). */
  camera_name?: string;
  /** More go2rtc streams: one extra camera button each (e.g. the second roof camera). */
  more_cameras?: { stream: string; name: string }[];
  door?: boolean;
}

export interface PennyTaskList {
  title: string;
  entity: string;
  /** Beacon family member whose colour and emoji the list uses. */
  member?: string;
  emoji?: string;
}

/** A chore that comes back every day, as a button on the home screen (DailyChores.tsx). */
export interface PennyDailyChore {
  /** What was done is saved under this, so keep it when changing the name. */
  id: string;
  name: string;
  emoji?: string;
}

export interface PennyConfig {
  weather: string;
  inside_temp?: string;
  va: string;
  intercom: string;
  white_noise?: string;
  /** Speaker the white noise plays on. Its own white noise ("Hey Google, play white noise") counts as on too. */
  white_noise_player?: string;
  people: { name: string; person: string }[];
  cameras: PennyCamera[];
  rooms: PennyRoom[];
  tasks: PennyTaskList[];
  daily_chores: PennyDailyChore[];
  /** Home Assistant camera entity -> go2rtc stream name, for live view and wall snapshots. */
  camera_streams: Record<string, string>;
  /** Friendlier names in room sheets. */
  sheet_names: Record<string, string>;
  /** Never shown in a room sheet: helpers, the wall itself, duplicate players. */
  sheet_hidden: string[];
  calendar: { days: number; start: number; end: number };
  busy_calendars: string[];
  /** Music Assistant's speakers, in the order of the Music screen. */
  music_players: { name: string; entity: string; kind?: 'tv' | 'all' }[];
  hidden_players: string[];
  /** Minutes between camera pictures while nobody is at the wall (Cameras.tsx). */
  nest_refresh_min: number;
  door_refresh_min: number;
  night_refresh_min: number;
  go2rtc_port: number;
}

export const PENNY_DEFAULTS: PennyConfig = {
  weather: 'weather.home',
  inside_temp: 'sensor.hallway_hallway_temperature',
  va: 'sensor.kitchen',
  intercom: 'sensor.307_third_st_front_door_call_status',
  white_noise: 'input_boolean.nursery_white_noise',
  white_noise_player: 'media_player.nursery_speaker',
  people: [
    { name: 'John', person: 'person.jonathan_grana' },
    { name: 'Steph', person: 'person.stephanie_grana' },
  ],
  cameras: [
    { name: 'Nursery', stream: 'nursery' },
    { name: 'Front door', door: true, entity: 'camera.307_third_st_front_door_main_door_station' },
    { name: 'Elevator', stream: 'entryway' },
  ],
  rooms: [
    { name: 'Living Room', area: 'living_room', light: 'light.living_room', cover: 'cover.living_room_shades', camera: 'living_room' },
    { name: 'Dining Room', area: 'dining_room', light: 'light.dining_room', cover: 'cover.dining_room_shades' },
    { name: 'Kitchen', area: 'kitchen', light: 'light.kitchen', camera: 'kitchen' },
    {
      name: 'Hallway', area: 'hallway', light: 'light.hallway_hallway', temp: 'sensor.hallway_hallway_temperature',
      humidity: 'sensor.hallway_hallway_humidity', climate: 'climate.hallway_hallway',
      camera: 'entryway', camera_name: 'Elevator', extra: ['camera.entryway_elevator'],
    },
    { name: 'Nursery', area: 'nursery', light: 'light.nursery', noise: 'input_boolean.nursery_white_noise', camera: 'nursery' },
    { name: 'Office', area: 'office', light: 'light.office_fan_light', fan: 'fan.office_fan' },
    { name: 'Bedroom', area: 'master_bedroom', light: 'light.master_bedroom_master_bedroom', cover: 'cover.bedroom_shades' },
    // The front door (lock + intercom) lives on the Front door camera tile and its alerts now.
    {
      name: 'Roof', area: 'roof', camera: 'roof', camera_name: 'Roof',
      more_cameras: [{ stream: 'roof_2', name: 'Roof 2' }],
    },
  ],
  tasks: [
    { title: 'John', entity: 'todo.john_tasks', member: 'John' },
    { title: 'Steph', entity: 'todo.steph_tasks', member: 'Steph' },
    { title: 'Family', entity: 'todo.tasks', member: 'Family' },
    { title: 'Grocery', entity: 'todo.shopping_list', emoji: '🛒' },
  ],
  daily_chores: [
    { id: 'feed-dog-morning', name: 'Feed the dog - morning', emoji: '☀️' },
    { id: 'feed-dog-night', name: 'Feed the dog - night', emoji: '🌙' },
  ],
  camera_streams: {
    'camera.nursery_nursery': 'nursery',
    'camera.living_room_living_room': 'living_room',
    'camera.entryway_elevator': 'entryway',
    'camera.kitchen_kitchen': 'kitchen',
    'camera.roof_roof_camera': 'roof',
    'camera.roof_roof_camera_2': 'roof_2',
  },
  sheet_names: {
    'lock.307_third_st_front_door_main_door_station_lock': 'Front door lock',
    'camera.307_third_st_front_door_main_door_station': 'Front door',
    'camera.entryway_elevator': 'Elevator',
    'camera.roof_roof_camera': 'Roof',
    'camera.roof_roof_camera_2': 'Roof 2',
  },
  sheet_hidden: [
    'switch.penny_timer_ringing', 'switch.office_fan_away_mode', 'switch.office_fan_adaptive_learning',
    'light.haos_kiosk_screen', 'media_player.haos_kiosk', 'media_player.penny_media_player', 'media_player.penny_preview',
    'switch.living_room_shades', 'switch.dining_room_shades', 'switch.bedroom_shades', 'switch.nursery_camera',
  ],
  calendar: { days: 5, start: 8, end: 20 },
  busy_calendars: ['calendar.john_busy', 'calendar.steph_busy'],
  music_players: [
    { name: 'Kitchen', entity: 'media_player.kitchen_display_music' },
    { name: 'Living Room', entity: 'media_player.living_room_soundbar_music', kind: 'tv' },
    { name: 'Bedroom', entity: 'media_player.bedroom_display_music' },
    { name: 'Nursery', entity: 'media_player.nursery_speaker_music' },
    { name: 'All speakers', entity: 'media_player.all_speakers_music', kind: 'all' },
  ],
  hidden_players: ['media_player.haos_kiosk', 'media_player.penny_preview', 'media_player.penny_media_player'],
  nest_refresh_min: 2,
  door_refresh_min: 2,
  night_refresh_min: 10,
  go2rtc_port: 1984,
};

/** A speaker playing white noise that Penny did not start (Google's "Relaxing Sounds", Spotify and so on). */
export function playsWhiteNoise(p?: { state: string; attributes: Record<string, any> }): boolean {
  if (!p || p.state !== 'playing') return false;
  const a = p.attributes || {};
  const text = [a.media_title, a.media_artist, a.media_album_name, a.app_name].filter(Boolean).join(' ');
  return /white noise|brown noise|pink noise|relaxing sounds|rain sounds|ocean sounds|sleep sounds/i.test(text);
}

/** Penny listening, thinking or talking at the wall. Counts as someone using the screen, like a touch. */
export function pennyBusy(states?: Record<string, { state: string }>): boolean {
  return ['listening', 'processing', 'responding'].includes(states?.['assist_satellite.penny_assist_satellite']?.state ?? '');
}
