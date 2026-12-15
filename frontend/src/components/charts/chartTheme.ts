// Recessive axis/grid styling shared by every chart. Colours are CSS variables
// so charts follow the palette and the theme without re-rendering.
const SANS = 'Hanken Grotesk Variable, Hanken Grotesk, system-ui, sans-serif';
export const AXIS_TICK = { fill: 'var(--muted)', fontSize: 12.5, fontFamily: SANS };
export const AXIS_LABEL = { fill: 'var(--muted)', fontSize: 12.5, fontFamily: SANS };
/** Thin dashed gridlines: pass with strokeDasharray={GRID_DASH}. */
export const GRID_STROKE = 'var(--grid)';
export const GRID_DASH = '2 4';
export const CURSOR = { stroke: 'var(--line-strong)', strokeWidth: 1 };
/** The surface a chart sits on (for marker outlines and hollow markers). */
export const CHART_SURFACE = 'var(--card)';

// One colour per metric, everywhere in the app: the three series inks plus the accent.
export const SERIES = {
  p50: 'var(--s2)',
  p99: 'var(--s1)',
  sent: 'var(--s1)',
  received: 'var(--accent)',
  outstanding: 'var(--s2)',
} as const;

// Fixed categorical order for comparing runs. Legends, tooltips and tables
// always give a second encoding (the run's name) beside the colour.
export const RUN_COLORS = ['var(--s1)', 'var(--accent)', 'var(--s4)', 'var(--s2)', 'var(--s5)', 'var(--s6)'];
