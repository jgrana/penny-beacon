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
  light?: string;
  cover?: string;
  fan?: string;
  noise?: string;
  lock?: string;
  temp?: string;
  humidity?: string;
  climate?: string;
  /** go2rtc stream for a camera button on the tile. */
  camera?: string;
  door?: boolean;
}

export interface PennyTaskList {
  title: string;
  entity: string;
  /** Beacon family member whose colour and emoji the list uses. */
  member?: string;
  emoji?: string;
}

export interface PennyConfig {
  weather: string;
  inside_temp?: string;
  va: string;
  intercom: string;
  white_noise?: string;
  people: { name: string; person: string }[];
  cameras: PennyCamera[];
  rooms: PennyRoom[];
  tasks: PennyTaskList[];
  calendar: { days: number; start: number; end: number };
  busy_calendars: string[];
  hidden_players: string[];
  nest_refresh_min: number;
  door_refresh_min: number;
  go2rtc_port: number;
}

export const PENNY_DEFAULTS: PennyConfig = {
  weather: 'weather.home',
  inside_temp: 'sensor.hallway_hallway_temperature',
  va: 'sensor.kitchen',
  intercom: 'sensor.307_third_st_front_door_call_status',
  white_noise: 'input_boolean.nursery_white_noise',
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
    { name: 'Living Room', light: 'light.living_room', cover: 'cover.living_room_shades' },
    { name: 'Dining Room', light: 'light.dining_room', cover: 'cover.dining_room_shades' },
    { name: 'Kitchen', light: 'light.kitchen' },
    {
      name: 'Hallway', light: 'light.hallway_hallway', temp: 'sensor.hallway_hallway_temperature',
      humidity: 'sensor.hallway_hallway_humidity', climate: 'climate.hallway_hallway',
    },
    { name: 'Nursery', light: 'light.nursery', noise: 'input_boolean.nursery_white_noise', camera: 'nursery' },
    { name: 'Office', light: 'light.office_fan_light', fan: 'fan.office_fan' },
    { name: 'Bedroom', light: 'light.master_bedroom_master_bedroom', cover: 'cover.bedroom_shades' },
    { name: 'Front Door', lock: 'lock.307_third_st_front_door_main_door_station_lock', door: true },
  ],
  tasks: [
    { title: 'John', entity: 'todo.john_tasks', member: 'John' },
    { title: 'Steph', entity: 'todo.steph_tasks', member: 'Steph' },
    { title: 'Family', entity: 'todo.tasks', member: 'Family' },
    { title: 'Grocery', entity: 'todo.shopping_list', emoji: '🛒' },
  ],
  calendar: { days: 5, start: 8, end: 20 },
  busy_calendars: ['calendar.john_busy'],
  hidden_players: ['media_player.haos_kiosk', 'media_player.penny_preview', 'media_player.penny_media_player'],
  nest_refresh_min: 10,
  door_refresh_min: 5,
  go2rtc_port: 1984,
};
