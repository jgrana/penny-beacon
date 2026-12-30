/**
 * Penny fork: links to the web. On a phone or a computer they open as usual. On the wall the kiosk opens them over
 * Penny, with a bar to come back (penny-kiosk, "Pages from the web"), while this page stays loaded underneath.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { pennyBusy } from './config';
import { browserModId, type Hass } from './useParentHass';

const onWall = () => browserModId() === 'haos_kiosk';

/** A web address that may be a link: http or https, nothing else. */
export function webUrl(url?: string): string | null {
  try { const u = new URL(url || ''); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}

export function WebLink({ url, className, label, children }: { url?: string; className?: string; label?: string; children: ReactNode }) {
  const href = webUrl(url);
  if (!href) return <span className={className}>{children}</span>;
  return <a className={className} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>{children}</a>;
}

/** Closes a web page that is open over Penny. The kiosk catches this address; nothing is ever loaded from it. */
export function backToPenny(doc: Document = window.parent.document) {
  const f = doc.createElement('iframe');
  f.style.display = 'none';
  f.src = 'penny-home:';
  doc.body.appendChild(f);
  window.setTimeout(() => f.remove(), 2000);
}

const POPUP = 'script.penny_popup';

/** Something Penny shows (the door, a timer that is done, an answer) must not stay hidden under a web page. */
export function useBackForPopups(hass: Hass | null, isWall = onWall(), back: () => void = backToPenny) {
  const at = hass?.states[POPUP]?.attributes.last_triggered as string | undefined;
  const seen = useRef(at);
  useEffect(() => {
    const before = seen.current;
    seen.current = at;
    if (isWall && before && at && at !== before) back();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
}

const RECENT_MS = 3 * 60000;
const USING_MS = 90 * 60000;

/** Is somebody using the wall? Then the kiosk leaves out its reload, which would throw them back to the dashboard. */
export function inUse(s: { now: number; touched: number; view: string; dialog: boolean; covered: boolean; popupAt: number; talking: boolean }) {
  const quiet = s.now - s.touched;
  if (s.talking || quiet < RECENT_MS || s.now - s.popupAt < RECENT_MS) return true;
  return quiet < USING_MS && (s.dialog || s.covered || !['dashboard', 'photos'].includes(s.view));
}

export function useWallHold(hass: Hass | null, view: string, isWall = onWall()) {
  const now = useRef({ hass, view });
  now.current = { hass, view };
  useEffect(() => {
    if (!isWall) return undefined;
    const top = window.parent as Window & { pennyHold?: () => boolean };
    let touched = 0;
    const touch = () => { touched = Date.now(); };
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('touchstart', touch, true);
    top.addEventListener('pointerdown', touch, true);
    const hold = () => {
      const { hass: h, view: v } = now.current;
      return inUse({
        now: Date.now(), touched, view: v, covered: top.document.hidden,
        dialog: !!document.querySelector('.modal, [role="dialog"]'),
        popupAt: Date.parse(h?.states[POPUP]?.attributes.last_triggered || '') || 0,
        talking: pennyBusy(h?.states),
      });
    };
    top.pennyHold = hold;
    // Home Assistant hangs up on a page that has been covered for five minutes; the doorbell has to get through.
    top.document.querySelector('home-assistant')?.dispatchEvent(new CustomEvent('hass-suspend-when-hidden', { detail: { suspend: false }, bubbles: true, composed: true }));
    return () => {
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('touchstart', touch, true);
      top.removeEventListener('pointerdown', touch, true);
      if (top.pennyHold === hold) delete top.pennyHold;
    };
  }, [isWall]);

  // Before an update installs itself, Home Assistant asks whether somebody is busy here (penny-view-assist penny/deploy.py).
  const conn = hass?.connection;
  useEffect(() => {
    if (!isWall || !conn) return undefined;
    let off: (() => void) | null = null;
    let gone = false;
    conn.subscribeEvents((ev) => {
      const { hass: h, view: v } = now.current;
      const hold = (window.parent as Window & { pennyHold?: () => boolean }).pennyHold;
      // Whoever is on What's new is waiting for the update.
      if (ev.data?.status === 'ask' && v !== 'whatsnew' && hold?.()) h?.callWS({ type: 'view_assist/penny_deploy', action: 'hold' }).catch(() => { /* then it installs */ });
    }, 'penny_deploy').then((u) => { if (gone) u(); else off = u; }).catch(() => { /* not allowed for this user */ });
    return () => { gone = true; off?.(); };
  }, [isWall, conn]);
}

/**
 * On the wall this page fills the screen: Home Assistant's bar with its menu goes. (Penny's cards in Home Assistant hide it too,
 * but the bar came back whenever those weren't loaded.) On a computer or phone it stays, that is where the settings are used.
 */
export function useNoTitleBar(isWall = onWall(), frame: Element | null = window.frameElement) {
  useEffect(() => {
    if (!isWall || !frame) return;
    const at = frame.getRootNode() as ShadowRoot;
    if (!at.host || at.querySelector('#penny-wall, #penny-full')) return;
    const style = frame.ownerDocument.createElement('style');
    style.id = 'penny-full';
    style.textContent = '.header { display: none !important; } iframe { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; border: 0; }';
    at.appendChild(style);
  }, [isWall, frame]);
}

/**
 * On the wall: no zooming with two fingers, and no browser menu when a finger rests on something (that menu also took the finger
 * away from whatever was under it). Saying no to the touch of the second finger is what keeps WebKitGTK from starting a zoom.
 */
export function useSteadyTouch(isWall = onWall(), windows: () => Window[] = () => (window.parent === window ? [window] : [window, window.parent])) {
  useEffect(() => {
    if (!isWall) return undefined;
    const no = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    const second = (e: TouchEvent) => { if (e.touches.length > 1) no(e); };
    const act = { capture: true, passive: false };
    const all = windows();
    const moves = new Set<Window>();
    // Listening to every move would make scrolling wait for this page, so only while there are two fingers.
    const offs = all.map((w) => {
      const start = (e: TouchEvent) => {
        second(e);
        if (e.touches.length > 1 && !moves.has(w)) { moves.add(w); w.addEventListener('touchmove', second, act); }
      };
      const end = (e: TouchEvent) => { if (e.touches.length < 2 && moves.delete(w)) w.removeEventListener('touchmove', second, act); };
      w.addEventListener('touchstart', start, act);
      w.addEventListener('touchend', end, true);
      w.addEventListener('touchcancel', end, true);
      w.addEventListener('contextmenu', no, true);
      return () => {
        w.removeEventListener('touchstart', start, act);
        w.removeEventListener('touchmove', second, act);
        w.removeEventListener('touchend', end, true);
        w.removeEventListener('touchcancel', end, true);
        w.removeEventListener('contextmenu', no, true);
      };
    });
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWall]);
}
