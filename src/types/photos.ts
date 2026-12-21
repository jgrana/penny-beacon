export type PhotoSource = 'local' | 'google_photos' | 'ha_media';

export interface Photo {
  url: string;
  caption?: string;
  date?: string;
  /** Penny fork: where it was taken, e.g. "Asbury Park, NJ". */
  place?: string;
  /** Penny fork: a small copy for the polaroids (Google Photos albums only). */
  thumb?: string;
  source: PhotoSource;
}

export type PhotoTransition = 'fade' | 'slide';

export interface PhotoConfig {
  sources: PhotoSource[];
  interval_seconds: number;
  transition: PhotoTransition;
  show_clock: boolean;
  show_weather: boolean;
}
