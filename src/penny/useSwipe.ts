/**
 * Penny fork: left/right swipes on the wall. The kiosk browser (WebKitGTK) sends touch events
 * for a finger, a mouse sends mouse events, so listen to both. A swipe that started on a
 * button must not also press it, hence the click guard.
 */
import { useMemo, useRef } from 'react';

const MIN = 60;

/** 1 = swiped left (go forward), -1 = swiped right (go back), 0 = not a swipe. */
export function swipeDir(dx: number, dy: number): 1 | 0 | -1 {
  if (Math.abs(dx) < MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

export function useSwipe(onSwipe: (dir: 1 | -1) => void) {
  const cb = useRef(onSwipe);
  cb.current = onSwipe;
  const from = useRef<{ x: number; y: number } | null>(null);
  const at = useRef({ x: 0, y: 0 });
  const swiped = useRef(0);

  return useMemo(() => {
    const begin = (p: { clientX: number; clientY: number }) => {
      from.current = { x: p.clientX, y: p.clientY };
      at.current = { ...from.current };
    };
    const move = (p: { clientX: number; clientY: number }) => { at.current = { x: p.clientX, y: p.clientY }; };
    const end = () => {
      const f = from.current;
      from.current = null;
      if (!f || Date.now() - swiped.current < 300) return;
      const dir = swipeDir(at.current.x - f.x, at.current.y - f.y);
      if (!dir) return;
      swiped.current = Date.now();
      cb.current(dir);
    };
    return {
      onTouchStart: (e: React.TouchEvent) => { if (e.touches.length === 1) begin(e.touches[0]); else from.current = null; },
      onTouchMove: (e: React.TouchEvent) => { if (e.touches[0]) move(e.touches[0]); },
      onTouchEnd: end,
      onTouchCancel: end,
      onMouseDown: begin,
      onMouseMove: (e: React.MouseEvent) => { if (from.current) move(e); },
      onMouseUp: end,
      onMouseLeave: () => { from.current = null; },
      onClickCapture: (e: React.MouseEvent) => {
        if (Date.now() - swiped.current < 400) { e.preventDefault(); e.stopPropagation(); }
      },
    };
  }, []);
}
