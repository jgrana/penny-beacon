/**
 * Penny fork: the paper of the Draw screen.
 *
 * It listens to touches themselves, not to pointer events: the wall's browser (WebKitGTK) turned a finger that stays on
 * the glass into a tap once it was lifted, or cancelled it, so nothing was drawn. Cancelling the touch at its start keeps
 * the browser's own gestures (scroll, long press, the right-click menu) out of it. A mouse works too, for computers.
 */
export const PAPER = '#fbf6ea';
export const RAINBOW = 'rainbow';
export type Pen = 'crayon' | 'marker' | 'pencil';
/** A pencil line is this much of the size that was picked. */
export const PENCIL = 1 / 3;
export type Tool = { kind: 'crayon'; color: string } | { kind: 'eraser' } | { kind: 'stamp'; stamp: string };

const UNDO = 8;
const GHOST_MS = 1200;
let lastTouch = 0;
if (typeof window !== 'undefined') window.addEventListener('touchstart', () => { lastTouch = Date.now(); }, { capture: true, passive: true });
/** Browsers send a mouse press after a touch, at the same place; by then something else can be there. */
export const isGhost = () => Date.now() - lastTouch < GHOST_MS;

/** x, y: the steadied line. fx, fy: where the finger really is. mx, my: how far the ink on the paper goes. */
interface Stroke { x: number; y: number; fx: number; fy: number; mx: number; my: number; at: number; vx: number; vy: number; pace: number }

/** The wall repaints about 30 times a second, so a line always came a little after the finger. */
const AHEAD_MS = 32;
const AHEAD_MAX = 70;
/** Where the finger will be when this is on the screen, from how fast it goes. */
export function ahead(s: { x: number; y: number; vx: number; vy: number }): [number, number] {
  const dx = s.vx * AHEAD_MS, dy = s.vy * AHEAD_MS;
  const far = Math.hypot(dx, dy);
  const k = far > AHEAD_MAX ? AHEAD_MAX / far : 1;
  return [s.x + dx * k, s.y + dy * k];
}

/** No news from a finger for this long: it rests, so the tip must not stay ahead of it. */
const REST_MS = 70;
/**
 * How much of a new reading the line takes, 0 to 1 (the "1 euro filter", Casiez 2012): a slow finger gets a steady line without
 * the shiver of the glass, a fast one is followed at once. The line is never more than about 3 px behind.
 */
export function follow(speed: number, ms: number): number {
  const cutoff = 3 + 0.05 * speed * 1000; // Hz; speed in px per ms
  return 1 / (1 + 1000 / (2 * Math.PI * cutoff * ms));
}
interface Step { page: HTMLCanvasElement; blank: boolean }

/** Wax on paper: a tile of the color with little holes. Every pixel is there or not, so overlapping bits of one line don't get darker. */
export function waxHoles(size: number, random: () => number = Math.random, share = 0.3): boolean[] {
  const raw = Array.from({ length: size * size }, () => random());
  const at = (x: number, y: number) => raw[((y + size) % size) * size + ((x + size) % size)];
  // Neighbors averaged, so the holes come in small clumps like the grain of paper.
  return raw.map((_, i) => {
    const x = i % size, y = Math.floor(i / size);
    return (at(x, y) * 2 + at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1)) / 6 < share;
  });
}

const now = () => performance.now();

export class Paper {
  tool: Tool = { kind: 'crayon', color: '#2563eb' };
  size = 30;
  /** Crayon: wax with holes. Marker: even ink. Pencil: thin and grainy. */
  pen: Pen = 'crayon';
  blank = true;
  onChange: () => void = () => {};
  private strokes = new Map<number, Stroke>();
  private steps: Step[] = [];
  private spare: HTMLCanvasElement[] = [];
  private wax = new Map<string, CanvasPattern | string>();
  private holes: { [pen in Pen]?: boolean[] } = {};
  private hue = 0;
  private tone: CanvasPattern | string = '#000'; // the ink of the last bit
  private canvas: HTMLCanvasElement;
  /** Lies over the paper and holds only the end of each line, up to and just ahead of the finger. It is wiped with every move. */
  private tips: HTMLCanvasElement | null;
  private frame = 0;
  private rest = 0;
  private wet: [number, number, number, number] | null = null;

  constructor(canvas: HTMLCanvasElement, tips: HTMLCanvasElement | null = null) { this.canvas = canvas; this.tips = tips; }

  /** How wide the line is on the paper. */
  private get width() { return this.tool.kind === 'eraser' ? this.size * 1.8 : this.pen === 'pencil' ? this.size * PENCIL : this.size; }
  private get g() { return this.canvas.getContext('2d'); }
  get canUndo() { return this.steps.length > 0; }
  get drawing() { return this.strokes.size > 0; }

  /** As big as its place on the screen. What was drawn stays. */
  fit() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h || (this.canvas.width === w && this.canvas.height === h)) return;
    const old = this.blank ? null : this.copy();
    this.canvas.width = w;
    this.canvas.height = h;
    if (this.tips) { this.tips.width = w; this.tips.height = h; }
    if (old) this.g?.drawImage(old, 0, 0);
  }

  private copy(): HTMLCanvasElement {
    const c = this.spare.pop() || document.createElement('canvas');
    if (c.width !== this.canvas.width || c.height !== this.canvas.height) { c.width = this.canvas.width; c.height = this.canvas.height; } else c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    c.getContext('2d')?.drawImage(this.canvas, 0, 0);
    return c;
  }
  private remember() {
    this.steps.push({ page: this.copy(), blank: this.blank });
    if (this.steps.length > UNDO) this.spare.push(this.steps.shift()!.page);
  }

  undo() {
    const step = this.steps.pop();
    const g = this.g;
    if (!step || !g) return;
    this.strokes.clear();
    this.drawTips();
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(step.page, 0, 0);
    this.blank = step.blank;
    this.spare.push(step.page);
    this.onChange();
  }

  /** An empty sheet, or one with an earlier drawing on it. */
  start(picture?: CanvasImageSource) {
    const g = this.g;
    this.strokes.clear();
    this.drawTips();
    this.spare.push(...this.steps.splice(0).map((s) => s.page));
    this.spare.length = Math.min(this.spare.length, 2);
    this.blank = !picture;
    if (!g) return;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (picture) g.drawImage(picture, 0, 0, this.canvas.width, this.canvas.height);
  }

  private ink(color: string): CanvasPattern | string {
    if (this.pen === 'marker') return color;
    const key = `${this.pen} ${color}`;
    const known = this.wax.get(key);
    if (known) return known;
    const n = 96;
    const tile = document.createElement('canvas');
    tile.width = n; tile.height = n;
    const t = tile.getContext('2d');
    let ink: CanvasPattern | string = color;
    if (t) {
      const holes = this.holes[this.pen] ||= waxHoles(n, Math.random, this.pen === 'pencil' ? 0.36 : 0.3);
      t.fillStyle = color;
      holes.forEach((hole, i) => { if (!hole) t.fillRect(i % n, Math.floor(i / n), 1, 1); });
      ink = this.g?.createPattern(tile, 'repeat') || color;
    }
    this.wax.set(key, ink);
    return ink;
  }

  /** Several readings can come before the screen is painted once; the tip is only drawn for the last. */
  private tipsSoon() {
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.drawTips(); });
    window.clearTimeout(this.rest);
    this.rest = window.setTimeout(() => { this.strokes.forEach((s) => { s.vx = 0; s.vy = 0; }); this.drawTips(); }, REST_MS);
  }

  private drawTips() {
    const g = this.tips?.getContext('2d');
    if (!g) return;
    if (this.wet) { const [a, b, c, d] = this.wet; g.clearRect(a, b, c - a, d - b); this.wet = null; }
    if (this.tool.kind === 'stamp' || !this.strokes.size) return;
    const erase = this.tool.kind === 'eraser';
    const width = this.width;
    g.strokeStyle = erase ? PAPER : this.tone;
    g.lineWidth = width;
    g.lineCap = 'round';
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    this.strokes.forEach((s) => {
      const [x, y] = ahead({ x: s.fx, y: s.fy, vx: s.vx, vy: s.vy });
      g.beginPath();
      g.moveTo(s.mx, s.my);
      g.quadraticCurveTo(s.x, s.y, x, y);
      g.stroke();
      const r = width / 2 + 2;
      box[0] = Math.min(box[0], s.mx - r, s.x - r, x - r); box[1] = Math.min(box[1], s.my - r, s.y - r, y - r);
      box[2] = Math.max(box[2], s.mx + r, s.x + r, x + r); box[3] = Math.max(box[3], s.my + r, s.y + r, y + r);
    });
    this.wet = [Math.floor(box[0]), Math.floor(box[1]), Math.ceil(box[2]), Math.ceil(box[3])];
  }

  private line(s: Stroke, x: number, y: number) {
    const g = this.g;
    if (!g) return;
    const erase = this.tool.kind === 'eraser';
    let color = this.tool.kind === 'crayon' ? this.tool.color : '#000';
    if (color === RAINBOW) {
      this.hue = (this.hue + Math.hypot(x - s.x, y - s.y) * 0.4) % 360;
      const step = this.pen === 'marker' ? 1 : 12; // every wax color is a tile that is kept
      color = `hsl(${Math.round(this.hue / step) * step}, 88%, 54%)`;
    }
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    this.tone = erase ? '#000' : this.ink(color);
    g.strokeStyle = this.tone;
    g.lineWidth = this.width;
    g.lineCap = 'round';
    // From the middle of the last bit to the middle of this one, with the finger's place as the bend: round, not cornered.
    const mx = (s.x + x) / 2, my = (s.y + y) / 2;
    g.beginPath();
    g.moveTo(s.mx, s.my);
    g.quadraticCurveTo(s.x, s.y, mx, my);
    g.stroke();
    Object.assign(s, { x, y, mx, my });
  }

  private stamp(x: number, y: number) {
    const g = this.g;
    if (!g || this.tool.kind !== 'stamp') return;
    g.globalCompositeOperation = 'source-over';
    g.font = `${Math.round(70 + this.size * 2.6)}px "Noto Color Emoji", "Apple Color Emoji", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#000';
    g.fillText(this.tool.stamp, x, y);
  }

  begin(id: number, x: number, y: number, at = now()) {
    if (!this.strokes.size) this.remember(); // fingers that draw together are one step
    if (this.tool.kind === 'stamp') this.stamp(x, y);
    const s = { x, y, fx: x, fy: y, mx: x, my: y, at, vx: 0, vy: 0, pace: 0 };
    this.strokes.set(id, s);
    if (this.tool.kind !== 'stamp') this.line(s, x + 0.1, y); // a tap is a dot
    if (this.tool.kind !== 'eraser') this.blank = false;
    this.drawTips();
  }
  /** `at` is when the finger was there, not when we hear of it: while the screen is painted, readings wait and then come all at once. */
  move(id: number, x: number, y: number, at = now()) {
    const s = this.strokes.get(id);
    if (!s || this.tool.kind === 'stamp' || Math.hypot(x - s.fx, y - s.fy) < 1.5) return;
    // Half the old speed, half the new: one jumpy reading doesn't throw the tip. A turn or a finger slowing down is followed at once.
    const ms = Math.max(4, at - s.at);
    const vx = (x - s.fx) / ms, vy = (y - s.fy) / ms;
    const turned = vx * s.vx + vy * s.vy < 0;
    const slower = Math.hypot(vx, vy) < Math.hypot(s.vx, s.vy);
    s.vx = turned ? 0 : slower ? vx : (s.vx + vx) / 2; s.vy = turned ? 0 : slower ? vy : (s.vy + vy) / 2;
    s.at = at; s.fx = x; s.fy = y;
    s.pace = (s.pace + Math.hypot(vx, vy)) / 2; // without direction, so a sharp turn stays sharp
    const k = follow(s.pace, ms);
    this.line(s, s.x + (x - s.x) * k, s.y + (y - s.y) * k);
    this.tipsSoon();
  }
  end(id: number) {
    const s = this.strokes.get(id);
    if (!s) return;
    // The ink stops a little before the finger; this is the rest of it.
    if (this.tool.kind !== 'stamp') { this.line(s, s.fx, s.fy); this.line(s, s.x, s.y); }
    this.strokes.delete(id);
    this.drawTips();
    if (!this.strokes.size) this.onChange();
  }

  /** The drawing on its paper, as base64 JPEG. */
  picture(): string | null {
    const c = document.createElement('canvas');
    c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d');
    if (!g || !c.width) return null;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(this.canvas, 0, 0);
    return c.toDataURL('image/jpeg', 0.82).split(',')[1] || null;
  }

  /** Listen to fingers and the mouse. Returns how to stop. */
  listen(): () => void {
    const c = this.canvas;
    const at = (p: { clientX: number; clientY: number }): [number, number] => {
      const box = c.getBoundingClientRect();
      return [(p.clientX - box.left) * (c.width / (box.width || 1)), (p.clientY - box.top) * (c.height / (box.height || 1))];
    };
    const when = (e: Event) => e.timeStamp || now();
    const each = (e: TouchEvent, what: (t: Touch) => void) => {
      if (e.cancelable) e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) what(e.changedTouches[i]);
    };
    const start = (e: TouchEvent) => each(e, (t) => this.begin(t.identifier + 1, ...at(t), when(e)));
    const move = (e: TouchEvent) => each(e, (t) => this.move(t.identifier + 1, ...at(t), when(e)));
    const end = (e: TouchEvent) => {
      each(e, (t) => this.end(t.identifier + 1));
      // A finger whose end never arrived must not hang on forever.
      if (!e.touches.length) [...this.strokes.keys()].forEach((id) => this.end(id));
    };
    const down = (e: MouseEvent) => { if (e.button === 0 && !isGhost()) { e.preventDefault(); this.begin(0, ...at(e), when(e)); } };
    const drag = (e: MouseEvent) => { if (this.strokes.has(0)) this.move(0, ...at(e), when(e)); };
    const up = () => this.end(0);
    const no = (e: Event) => e.preventDefault();
    const act = { passive: false };
    c.addEventListener('touchstart', start, act);
    c.addEventListener('touchmove', move, act);
    c.addEventListener('touchend', end, act);
    c.addEventListener('touchcancel', end, act);
    c.addEventListener('mousedown', down);
    c.addEventListener('contextmenu', no);
    window.addEventListener('mousemove', drag);
    window.addEventListener('mouseup', up);
    return () => {
      cancelAnimationFrame(this.frame);
      window.clearTimeout(this.rest);
      c.removeEventListener('touchstart', start);
      c.removeEventListener('touchmove', move);
      c.removeEventListener('touchend', end);
      c.removeEventListener('touchcancel', end);
      c.removeEventListener('mousedown', down);
      c.removeEventListener('contextmenu', no);
      window.removeEventListener('mousemove', drag);
      window.removeEventListener('mouseup', up);
    };
  }
}
