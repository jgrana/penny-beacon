/**
 * Penny fork: the whale button in the top left that opens Beacon's side menu.
 * Inside Home Assistant the menu stays hidden so the wall gets the full width.
 * The menu closes again after a pick, a tap outside it, or 30 s untouched.
 */
import { useEffect, useRef, useState } from 'react';
import { playDelight, tapCounter } from './delight';
import { PennyWhale } from './DelightLayer';
import './penny-menu.css';

interface Props {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  /** What Penny wears today, see outfit() in delight.ts. */
  mood?: string;
}

const AWAKE_MS = 7000;
const NAP_MS = 40000;

export function PennyMenuButton({ open, onToggle, onClose, mood }: Props) {
  // She moves for a few seconds, rests, and wakes up when touched.
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    const id = window.setTimeout(() => setAwake((a) => !a), awake || open ? AWAKE_MS : NAP_MS);
    return () => window.clearTimeout(id);
  }, [awake, open]);
  // Easter egg: five quick taps and she does a barrel roll.
  const tickle = useRef(tapCounter(5)).current;
  useEffect(() => {
    if (!open) return;
    let timer = window.setTimeout(onClose, 30000);
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(onClose, 30000); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', poke, true);
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', poke, true);
      window.removeEventListener('keydown', key);
    };
  }, [open, onClose]);

  return (
    <>
      {open && <div className="penny-menu-scrim" onClick={onClose} aria-hidden="true" />}
      <button
        type="button"
        className={`penny-menu-btn${open ? ' penny-menu-btn--open' : ''}`}
        onClick={() => {
          setAwake(true);
          if (tickle()) { onClose(); playDelight('roll'); } else onToggle();
        }}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
      >
        <PennyWhale mood={mood} className={awake || open ? 'awake' : ''} />
      </button>
    </>
  );
}
