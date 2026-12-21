/**
 * Penny fork: "Floating polaroids" screen saver.
 *
 * Photos from the Photos sources (Google Photos shared albums, the photo
 * folder, Home Assistant media) drift up the wall as polaroids at a few
 * depths, with a large clock and date in the middle. Only transform and
 * opacity animate, through the Web Animations API, so the Pi's browser can
 * keep it smooth. Tapping anywhere is handled by the screen saver overlay.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { getPhotos } from '../api/photos';
import { withDeviceSession } from '../api/device-session';
import type { Photo, PhotoSource } from '../types/photos';
import '@fontsource-variable/caveat';
import './polaroids.css';

const SOURCES: PhotoSource[] = ['ha_media', 'local', 'google_photos'];
/** Home Assistant's signed media URLs expire after 24 hours; reload well before. */
const RELOAD_MS = 6 * 60 * 60 * 1000;
/** A new polaroid sets off this often. */
const SPAWN_MS = 3_800;
/** Never more than this many on screen. */
export const MAX_CARDS = 13;
/** Cards already on their way when the saver opens, as a share of their trip. */
const OPENING_PROGRESS = [0.06, 0.16, 0.26, 0.36, 0.46, 0.56, 0.66, 0.76, 0.86];
/** Columns a card can travel in (percent of width, card centre); each card wanders a little off its column. */
const LANES = [11, 27, 43, 57, 73, 89];
/** Depth range: far cards are smaller, darker and slower. */
const DEPTH_MIN = 0.55;
const DEPTH_MAX = 1.02;
/** Keyframes per trip: enough that the sway curve reads as a curve. */
const PATH_STEPS = 32;
/** The clock moves between these spots (percent) so nothing burns in. */
const CLOCK_SPOTS = [
  { x: 50, y: 46 },
  { x: 47, y: 40 },
  { x: 53, y: 52 },
  { x: 50, y: 58 },
  { x: 46, y: 50 },
  { x: 54, y: 42 },
];
const CLOCK_MOVE_MS = 60_000;

interface Card {
  id: number;
  photo: Photo;
  /** Thumbnail object URL, or the photo's own URL. */
  src: string;
  /** Centre of the card, percent of width. */
  x: number;
  /** DEPTH_MIN (far) to DEPTH_MAX (near). */
  depth: number;
  /** Resting tilt at the start and end of the trip, degrees. */
  rotateFrom: number;
  rotateTo: number;
  /** Side-to-side sway: amplitude in px, cycles per trip, phase. */
  sway: number;
  swayCycles: number;
  swayPhase: number;
  /** How far the card leans into its sway, degrees. */
  lean: number;
  durationMs: number;
  /** Start part-way through the trip (0 to 1). */
  progress: number;
  note: PolaroidNote;
  /** A slight slant, as if written by hand. */
  slant: number;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface PolaroidNote {
  /** "June 14, 2025", or empty. */
  date: string;
  /** "Asbury Park, NJ", or empty. */
  place: string;
}

/**
 * What is written on the polaroid's strip: when and where the photo was
 * taken. `photo.date` is the camera's local time ("2025-06-14T18:02:11"), so
 * it is read as written rather than through a time zone.
 */
export function polaroidNote(photo: Photo): PolaroidNote {
  let date = '';
  const m = (photo.date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (year > 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      date = `${MONTHS[month - 1]} ${day}, ${year}`;
    }
  }
  const place = (photo.place || '').trim();
  return { date, place: place.length > 34 ? `${place.slice(0, 33)}…` : place };
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function random(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** Thumbnail edge in pixels: a near card is at most about 400 px wide. */
const THUMB_PX = 560;
/** Thumbnails kept between trips; older ones are released. */
const THUMB_CACHE = 40;

/**
 * Load a photo and shrink it to a square thumbnail, so the Pi never holds
 * several 2560 px Google pictures at once. Resolves to an object URL, to the
 * original URL when the shrink is not possible, or null when the photo does
 * not load (it is skipped this time round).
 */
async function loadPolaroidImage(url: string): Promise<string | null> {
  const fast = await loadWithBitmap(url);
  if (fast !== undefined) return fast;
  return loadWithImage(url);
}

/** Pixels the photo is decoded at before cropping (its width). */
const DECODE_PX = 900;

/**
 * Decode through createImageBitmap, which resizes while decoding and does it
 * off the main thread, so a new card never makes the ones in flight stutter.
 * Resolves to undefined when this browser can't, so the caller falls back.
 */
async function loadWithBitmap(url: string): Promise<string | null | undefined> {
  if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function' || typeof document === 'undefined') {
    return undefined;
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 20_000);
  try {
    const response = await fetch(url, { signal: controller?.signal, credentials: 'same-origin' });
    if (!response.ok) return null;
    const blob = await response.blob();
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(blob, { resizeWidth: DECODE_PX, resizeQuality: 'high' });
    } catch {
      return undefined;
    }
    try {
      return (await cropToSquare(bitmap, bitmap.width, bitmap.height)) ?? undefined;
    } finally {
      bitmap.close();
    }
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function loadWithImage(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(url);
      return;
    }
    const img = new Image();
    const timer = setTimeout(() => finish(null), 20_000);
    function finish(result: string | null) {
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.src = '';
      resolve(result);
    }
    img.decoding = 'async';
    img.onload = () => {
      void shrink(img).then((thumb) => finish(thumb ?? url));
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function shrink(img: HTMLImageElement): Promise<string | null> {
  return cropToSquare(img, img.naturalWidth, img.naturalHeight);
}

async function cropToSquare(source: CanvasImageSource, w: number, h: number): Promise<string | null> {
  try {
    const side = Math.min(w, h);
    if (!side) return null;
    const out = Math.min(THUMB_PX, side);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    // Centre crop; tall photos keep more of the top, where faces usually are.
    const sx = (w - side) / 2;
    const sy = (h - side) * 0.3;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, out, out);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    canvas.width = 0;
    canvas.height = 0;
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    // A cross-origin picture taints the canvas; show it as it is.
    return null;
  }
}

export function PolaroidScreenSaver({
  photoDirectory,
  onUnavailable,
}: {
  photoDirectory?: string;
  onUnavailable: () => void;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const queueRef = useRef<Photo[]>([]);
  const nextIdRef = useRef(1);
  const laneHistoryRef = useRef<number[]>([]);
  const cardsRef = useRef<Card[]>([]);
  cardsRef.current = cards;
  const thumbsRef = useRef<Map<string, string>>(new Map());

  // Release every thumbnail when the saver closes.
  useEffect(() => {
    const thumbs = thumbsRef.current;
    return () => {
      thumbs.forEach((src) => {
        if (src.startsWith('blob:')) URL.revokeObjectURL(src);
      });
      thumbs.clear();
    };
  }, []);

  const imageFor = useCallback(async (photo: Photo): Promise<string | null> => {
    const thumbs = thumbsRef.current;
    const cached = thumbs.get(photo.url);
    if (cached) {
      thumbs.delete(photo.url);
      thumbs.set(photo.url, cached);
      return cached;
    }
    const src = await loadPolaroidImage(withDeviceSession(photo.url));
    if (!src) return null;
    thumbs.set(photo.url, src);
    if (thumbs.size > THUMB_CACHE) {
      const onScreen = new Set(cardsRef.current.map((c) => c.photo.url));
      for (const [key, value] of thumbs) {
        if (thumbs.size <= THUMB_CACHE) break;
        if (onScreen.has(key) || key === photo.url) continue;
        if (value.startsWith('blob:')) URL.revokeObjectURL(value);
        thumbs.delete(key);
      }
    }
    return src;
  }, []);

  // Load the photo list, then reload so signed URLs never go stale.
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      getPhotos(SOURCES, photoDirectory)
        .then((list) => {
          if (cancelled) return;
          setPhotos(list);
          queueRef.current = [];
        })
        .catch((err: unknown) => {
          console.error(err);
          if (!cancelled) setPhotos((prev) => prev ?? []);
        });
    };
    load();
    const reload = setInterval(load, RELOAD_MS);
    return () => {
      cancelled = true;
      clearInterval(reload);
    };
  }, [photoDirectory]);

  useEffect(() => {
    if (photos && photos.length === 0) onUnavailable();
  }, [photos, onUnavailable]);

  const nextPhoto = useCallback((): Photo | null => {
    const list = photos ?? [];
    if (list.length === 0) return null;
    const onScreen = new Set(cardsRef.current.map((c) => c.photo.url));
    for (let tries = 0; tries < list.length + 1; tries += 1) {
      if (queueRef.current.length === 0) queueRef.current = shuffle(list);
      const photo = queueRef.current.shift()!;
      if (!onScreen.has(photo.url) || list.length <= onScreen.size) return photo;
    }
    return queueRef.current.shift() ?? list[0];
  }, [photos]);

  const pickLane = useCallback((): number => {
    // One of the two columns that have waited longest, so cards spread evenly
    // across the wall and each column's cards stay well apart.
    const history = laneHistoryRef.current;
    const waited = LANES.map((_, i) => ({ i, last: history.lastIndexOf(i) }))
      .sort((a, b) => a.last - b.last)
      .slice(0, 2);
    const lane = waited[Math.floor(Math.random() * waited.length)].i;
    laneHistoryRef.current = [...history, lane].slice(-LANES.length * 2);
    return lane;
  }, []);

  const makeCard = useCallback(
    (photo: Photo, src: string, progress: number): Card => {
      const depth = random(DEPTH_MIN, DEPTH_MAX);
      const near = (depth - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN);
      const tilt = random(-10, 10);
      return {
        id: nextIdRef.current++,
        photo,
        src,
        x: LANES[pickLane()] + random(-3, 3),
        depth,
        rotateFrom: tilt,
        rotateTo: tilt + random(-8, 8),
        sway: random(35, 95) * (0.6 + 0.4 * near),
        swayCycles: random(0.7, 1.6),
        swayPhase: random(0, Math.PI * 2),
        lean: random(4, 9),
        // Near cards move faster than far ones, like real depth.
        durationMs: Math.round(84_000 - near * 34_000),
        progress,
        note: polaroidNote(photo),
        slant: random(-2.5, 1.5),
      };
    },
    [pickLane],
  );

  const launch = useCallback(
    async (progress = 0) => {
      if (cardsRef.current.length >= MAX_CARDS) return;
      const photo = nextPhoto();
      if (!photo) return;
      const src = await imageFor(photo);
      if (!src) return;
      const card = makeCard(photo, src, progress);
      setCards((prev) => (prev.length >= MAX_CARDS ? prev : [...prev, card]));
    },
    [nextPhoto, makeCard, imageFor],
  );

  // Fill the screen at once, then keep a steady stream going.
  useEffect(() => {
    if (!photos || photos.length === 0) return;
    setCards([]);
    cardsRef.current = [];
    const shown = Math.min(OPENING_PROGRESS.length, photos.length);
    OPENING_PROGRESS.slice(0, shown).forEach((p) => {
      void launch(p);
    });
    const spawn = setInterval(() => {
      void launch(0);
    }, SPAWN_MS);
    return () => clearInterval(spawn);
  }, [photos]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = useCallback((id: number) => {
    setCards((prev) => prev.filter((c) => c.id !== id));
  }, []);

  return (
    <div className="penny-polaroids" data-testid="screensaver-polaroids">
      <div className="penny-polaroids-glow" />
      {cards.map((card) => (
        <PolaroidCard key={card.id} card={card} onDone={remove} />
      ))}
      <PolaroidClock />
    </div>
  );
}

/**
 * The clock lives in its own component so its once-a-second tick re-renders
 * only itself, not every card. It glides between spots with a transform
 * (no layout work), so nothing burns in.
 */
const PolaroidClock = memo(function PolaroidClock() {
  const [now, setNow] = useState(() => new Date());
  const [clockSpot, setClockSpot] = useState(0);

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 1000);
    const move = setInterval(() => setClockSpot((s) => (s + 1) % CLOCK_SPOTS.length), CLOCK_MOVE_MS);
    return () => {
      clearInterval(tick);
      clearInterval(move);
    };
  }, []);

  const spot = CLOCK_SPOTS[clockSpot];
  return (
    <div
      className="penny-polaroids-clock-track"
      style={{ transform: `translate3d(${spot.x - 50}%, ${spot.y - 50}%, 0)` }}
    >
      <div className="penny-polaroids-clock" data-testid="screensaver-clock">
        <div className="penny-polaroids-time">{format(now, 'h:mm')}</div>
        <div className="penny-polaroids-date">{format(now, 'EEEE, MMMM d')}</div>
      </div>
    </div>
  );
});

/**
 * The card's whole trip as keyframes: straight up at a steady speed while it
 * sways side to side and leans into each swing, like a leaf on a draught.
 */
export function polaroidKeyframes(card: Card, travel: number): Keyframe[] {
  const frames: Keyframe[] = [];
  const fade = 0.035;
  for (let i = 0; i <= PATH_STEPS; i += 1) {
    const t = i / PATH_STEPS;
    const angle = card.swayPhase + t * card.swayCycles * Math.PI * 2;
    // Ease the sway in and out so cards enter and leave straight.
    const envelope = Math.sin(Math.PI * t) ** 0.6;
    const x = card.sway * Math.sin(angle) * envelope;
    const rotate = card.rotateFrom + (card.rotateTo - card.rotateFrom) * t + card.lean * Math.cos(angle) * envelope;
    const opacity = t < fade ? t / fade : t > 1 - fade ? (1 - t) / fade : 1;
    frames.push({
      transform: `translate3d(${x.toFixed(1)}px, ${(-travel * t).toFixed(1)}px, 0) rotate(${rotate.toFixed(2)}deg) scale(${card.depth.toFixed(3)})`,
      opacity: Number(Math.max(0, Math.min(1, opacity)).toFixed(3)),
      offset: t,
    });
  }
  return frames;
}

const PolaroidCard = memo(function PolaroidCard({ card, onDone }: { card: Card; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.animate !== 'function') {
      // No Web Animations (tests): retire the card after its trip.
      const timer = setTimeout(() => onDone(card.id), card.durationMs * (1 - card.progress));
      return () => clearTimeout(timer);
    }
    const viewport = el.parentElement?.clientHeight || window.innerHeight || 1920;
    const travel = viewport + el.offsetHeight + 80;
    const animation = el.animate(polaroidKeyframes(card, travel), {
      duration: card.durationMs,
      easing: 'linear',
      fill: 'both',
    });
    animation.currentTime = card.durationMs * card.progress;
    animation.onfinish = () => onDone(card.id);
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [card, onDone]);

  return (
    <div
      ref={ref}
      className={`penny-polaroid${card.depth < 0.72 ? ' penny-polaroid--far' : ''}`}
      data-testid="screensaver-polaroid"
      style={{ left: `${card.x}%`, zIndex: Math.round(card.depth * 100) }}
    >
      <div className="penny-polaroid-photo">
        <img src={card.src} alt="" draggable={false} decoding="async" />
      </div>
      <div className="penny-polaroid-caption">
        {(card.note.date || card.note.place) && (
          <div className="penny-polaroid-note" style={{ transform: `rotate(${card.slant}deg)` }}>
            {card.note.date && <div className="penny-polaroid-date">{card.note.date}</div>}
            {card.note.place && <div className="penny-polaroid-place">{card.note.place}</div>}
          </div>
        )}
      </div>
    </div>
  );
});
