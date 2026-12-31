/**
 * Penny fork: the paper of the Draw screen.
 *
 * It listens to touches themselves, not to pointer events: the wall's browser (WebKitGTK) turned a finger that stays on
 * the glass into a tap once it was lifted, or cancelled it, so nothing was drawn. Cancelling the touch at its start keeps
 * the browser's own gestures (scroll, long press, the right-click menu) out of it. A mouse works too, for computers.
 */
export const PAPER = '#fbf6ea';
export const RAINBOW = 'rainbow';
export type Tool = { kind: 'crayon'; color: string } | { kind: 'eraser' } | { kind: 'stamp'; stamp: string };

const UNDO = 8;
const GHOST_MS = 1200;
let lastTouch = 0;
if (typeof window !== 'undefined') window.addEventListener('touchstart', () => { lastTouch = Date.now(); }, { capture: true, passive: true });
/** Browsers send a mouse press after a touch, at the same place; by then something else can be there. */
export const isGhost = () => Date.now() - lastTouch < GHOST_MS;

interface Stroke { x: number; y: number; mx: number; my: number; at: number; vx: number; vy: number }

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
interface Step { page: HTMLCanvasElement; blank: boolean }

/** Wax on paper: a tile of the color with little holes. Every pixel is there or not, so overlapping bits of one line don't get darker. */
export function waxHoles(size: number, random: () => number = Math.random): boolean[] {
  const raw = Array.from({ length: size * size }, () => random());
  const at = (x: number, y: number) => raw[((y + size) % size) * size + ((x + size) % size)];
  // Neighbors averaged, so the holes come in small clumps like the grain of paper.
  return raw.map((_, i) => {
    const x = i % size, y = Math.floor(i / size);
    return (at(x, y) * 2 + at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1)) / 6 < 0.3;
  });
}

const now = () => performance.now();

export class Paper {
  tool: Tool = { kind: 'crayon', color: '#2563eb' };
  size = 30;
  /** Smooth, even ink instead of wax. */
  marker = false;
  blank = true;
  onChange: () => void = () => {};
  private strokes = new Map<number, Stroke>();
  private steps: Step[] = [];
  private spare: HTMLCanvasElement[] = [];
  private wax = new Map<string, CanvasPattern | string>();
  private holes: boolean[] | null = null;
  private hue = 0;
  private tone: CanvasPattern | string = '#000'; // the ink of the last bit
  private canvas: HTMLCanvasElement;
  /** Lies over the paper and holds only the end of each line, up to and just ahead of the finger. It is wiped with every move. */
  private tips: HTMLCanvasElement | null;
  private wet: [number, number, number, number] | null = null;

  constructor(canvas: HTMLCanvasElement, tips: HTMLCanvasElement | null = null) { this.canvas = canvas; this.tips = tips; }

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
    if (this.marker) return color;
    const known = this.wax.get(color);
    if (known) return known;
    const n = 96;
    const tile = document.createElement('canvas');
    tile.width = n; tile.height = n;
    const t = tile.getContext('2d');
    let ink: CanvasPattern | string = color;
    if (t) {
      this.holes = this.holes || waxHoles(n);
      t.fillStyle = color;
      this.holes.forEach((hole, i) => { if (!hole) t.fillRect(i % n, Math.floor(i / n), 1, 1); });
      ink = this.g?.createPattern(tile, 'repeat') || color;
    }
    this.wax.set(color, ink);
    return ink;
  }

  private drawTips() {
    const g = this.tips?.getContext('2d');
    if (!g) return;
    if (this.wet) { const [a, b, c, d] = this.wet; g.clearRect(a, b, c - a, d - b); this.wet = null; }
    if (this.tool.kind === 'stamp' || !this.strokes.size) return;
    const erase = this.tool.kind === 'eraser';
    const width = erase ? this.size * 1.8 : this.size;
    g.strokeStyle = erase ? PAPER : this.tone;
    g.lineWidth = width;
    g.lineCap = 'round';
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    this.strokes.forEach((s) => {
      const [x, y] = ahead(s);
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
      const step = this.marker ? 1 : 12; // every wax color is a tile that is kept
      color = `hsl(${Math.round(this.hue / step) * step}, 88%, 54%)`;
    }
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    this.tone = erase ? '#000' : this.ink(color);
    g.strokeStyle = this.tone;
    g.lineWidth = erase ? this.size * 1.8 : this.size;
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

  begin(id: number, x: number, y: number) {
    if (!this.strokes.size) this.remember(); // fingers that draw together are one step
    if (this.tool.kind === 'stamp') this.stamp(x, y);
    const s = { x, y, mx: x, my: y, at: now(), vx: 0, vy: 0 };
    this.strokes.set(id, s);
    if (this.tool.kind !== 'stamp') this.line(s, x + 0.1, y); // a tap is a dot
    if (this.tool.kind !== 'eraser') this.blank = false;
    this.drawTips();
  }
  move(id: number, x: number, y: number) {
    const s = this.strokes.get(id);
    if (!s || this.tool.kind === 'stamp' || Math.hypot(x - s.x, y - s.y) < 1.5) return;
    // Half the old speed, half the new: one jumpy reading doesn't throw the tip, and a turn is followed at once.
    const t = now(), ms = Math.max(4, t - s.at);
    const vx = (x - s.x) / ms, vy = (y - s.y) / ms;
    const turned = vx * s.vx + vy * s.vy < 0;
    s.vx = turned ? 0 : (s.vx + vx) / 2; s.vy = turned ? 0 : (s.vy + vy) / 2; s.at = t;
    this.line(s, x, y);
    this.drawTips();
  }
  end(id: number) {
    const s = this.strokes.get(id);
    if (!s) return;
    // The curve stops halfway to the last point; this is the rest of it.
    if (this.tool.kind !== 'stamp') this.line(s, s.x, s.y);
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
    const each = (e: TouchEvent, what: (t: Touch) => void) => {
      if (e.cancelable) e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) what(e.changedTouches[i]);
    };
    const start = (e: TouchEvent) => each(e, (t) => this.begin(t.identifier + 1, ...at(t)));
    const move = (e: TouchEvent) => each(e, (t) => this.move(t.identifier + 1, ...at(t)));
    const end = (e: TouchEvent) => {
      each(e, (t) => this.end(t.identifier + 1));
      // A finger whose end never arrived must not hang on forever.
      if (!e.touches.length) [...this.strokes.keys()].forEach((id) => this.end(id));
    };
    const down = (e: MouseEvent) => { if (e.button === 0 && !isGhost()) { e.preventDefault(); this.begin(0, ...at(e)); } };
    const drag = (e: MouseEvent) => { if (this.strokes.has(0)) this.move(0, ...at(e)); };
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
