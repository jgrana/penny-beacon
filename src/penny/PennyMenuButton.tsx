/**
 * Penny fork: the whale button in the top left that opens Beacon's side menu.
 * Inside Home Assistant the menu stays hidden so the wall gets the full width.
 * The menu closes again after a pick, a tap outside it, or 30 s untouched.
 */
import { useEffect } from 'react';
import whale from './penny-whale.svg';
import './penny-menu.css';

interface Props {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}

export function PennyMenuButton({ open, onToggle, onClose }: Props) {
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
        onClick={onToggle}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
      >
        <img src={whale} alt="" width={48} height={48} />
      </button>
    </>
  );
}
