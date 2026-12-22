import type { Theme } from './index';

/** Penny: the Grana family wall's dark navy look. */
export const penny: Theme = {
  id: 'penny',
  name: 'Penny',
  colors: {
    background: '#0b1120',
    surface: '#131c2f',
    text: '#eaf0ff',
    textSecondary: '#8b9bb8',
    textMuted: '#8b9bb8',
    gridLines: '#24304a',
    accent: '#3b82f6',
    accentForeground: '#ffffff',
    brandText: '#93c5fd',
    headerBg: '#0f1729',
    todayHighlight: 'rgba(59, 130, 246, 0.08)',
    shadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
  },
  eventColors: ['#3b82f6', '#ec4899', '#22c55e', '#f97316', '#14b8a6', '#a78bfa'],
  fonts: {
    display: "'Fraunces', serif",
    body: "'Inter', system-ui, -apple-system, sans-serif",
    mono: "'JetBrains Mono', 'SF Mono', 'Fira Code', monospace",
  },
};
