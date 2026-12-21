/**
 * Penny fork: "Floating polaroids" screen saver.
 *
 * Photos from the Photos sources (Google Photos shared albums, the photo
 * folder, Home Assistant media) drift up the wall as polaroids at a few
 * depths, with a large clock and date in the middle. Only transform and
 * opacity animate, through the Web Animations API, so the Pi's browser can
 * keep it smooth. Tapping anywhere is handled by the screen saver overlay.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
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
const SPAWN_MS = 7_000;
/** Never more than this many on screen. */
const MAX_CARDS = 7;
/** Cards already on their way when the saver opens, as a share of their trip. */
const OPENING_PROGRESS = [0.12, 0.34, 0.56, 0.78];
/** Columns a card can travel in (percent of width, card centre). */
const LANES = [16, 38, 62, 84];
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
  lane: number;
  /** 0.68 (far) to 1.05 (near). */
  depth: number;
  rotateFrom: number;
  rotateTo: number;
  sway: number;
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
function loadPolaroidImage(url: string): Promise<string | null> {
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

async function shrink(img: HTMLImageElement): Promise<string | null> {
  try {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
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
    ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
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
  const [now, setNow] = useState(() => new Date());
  const [clockSpot, setClockSpot] = useState(0);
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

  // Clock.
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 1000);
    const move = setInterval(() => setClockSpot((s) => (s + 1) % CLOCK_SPOTS.length), CLOCK_MOVE_MS);
    return () => {
      clearInterval(tick);
      clearInterval(move);
    };
  }, []);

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
    const recent = laneHistoryRef.current.slice(-2);
    const free = LANES.map((_, i) => i).filter((i) => !recent.includes(i));
    const lane = free[Math.floor(Math.random() * free.length)];
    laneHistoryRef.current = [...laneHistoryRef.current, lane].slice(-4);
    return lane;
  }, []);

  const makeCard = useCallback(
    (photo: Photo, src: string, progress: number): Card => {
      const depth = random(0.68, 1.05);
      const tilt = random(-9, 9);
      return {
        id: nextIdRef.current++,
        photo,
        src,
        lane: pickLane(),
        depth,
        rotateFrom: tilt,
        rotateTo: tilt + random(-6, 6),
        sway: random(-40, 40),
        // Near cards move faster than far ones, like real depth.
        durationMs: Math.round(78_000 - (depth - 0.68) * 60_000),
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

  const spot = CLOCK_SPOTS[clockSpot];

  return (
    <div className="penny-polaroids" data-testid="screensaver-polaroids">
      <div className="penny-polaroids-glow" />
      {cards.map((card) => (
        <PolaroidCard key={card.id} card={card} onDone={remove} />
      ))}
      <div
        className="penny-polaroids-clock"
        data-testid="screensaver-clock"
        style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
      >
        <div className="penny-polaroids-time">{format(now, 'h:mm')}</div>
        <div className="penny-polaroids-date">{format(now, 'EEEE, MMMM d')}</div>
      </div>
    </div>
  );
}

function PolaroidCard({ card, onDone }: { card: Card; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.animate !== 'function') {
      // No Web Animations (tests): retire the card after its trip.
      const timer = setTimeout(() => onDone(card.id), card.durationMs * (1 - card.progress));
      return () => clearTimeout(timer);
    }
    const viewport = window.innerHeight || 1920;
    const travel = viewport + el.offsetHeight + 80;
    const at = (y: number, x: number, r: number) =>
      `translate3d(${x}px, ${-y}px, 0) rotate(${r}deg) scale(${card.depth})`;
    const midRotate = (card.rotateFrom + card.rotateTo) / 2;
    const animation = el.animate(
      [
        { transform: at(0, 0, card.rotateFrom), opacity: 0, offset: 0 },
        { transform: at(travel * 0.04, card.sway * 0.1, card.rotateFrom), opacity: 1, offset: 0.04 },
        { transform: at(travel * 0.5, card.sway, midRotate), opacity: 1, offset: 0.5 },
        { transform: at(travel * 0.96, card.sway * 0.2, card.rotateTo), opacity: 1, offset: 0.96 },
        { transform: at(travel, 0, card.rotateTo), opacity: 0, offset: 1 },
      ],
      { duration: card.durationMs, easing: 'linear', fill: 'both' },
    );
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
      className={`penny-polaroid${card.depth < 0.8 ? ' penny-polaroid--far' : ''}`}
      data-testid="screensaver-polaroid"
      style={{ left: `${LANES[card.lane]}%`, zIndex: Math.round(card.depth * 100) }}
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
}
