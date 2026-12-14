// Recessive axis/grid styling shared by every chart.
// Axis ticks are set in JetBrains Mono: engineering figures, aligned digits.
export const AXIS_TICK = { fill: '#6f6880', fontSize: 11, fontFamily: 'JetBrains Mono Variable, JetBrains Mono, monospace' };
export const AXIS_LABEL = { fill: '#8A8398', fontSize: 11, fontFamily: 'Inter Variable, Inter, sans-serif' };
export const GRID_STROKE = 'rgba(32,26,53,0.07)';
export const CURSOR = { stroke: '#5b45d6', strokeOpacity: 0.25, strokeWidth: 1, strokeDasharray: '3 3' };

// One colour per metric, everywhere in the app (validated with the dataviz palette checks).
export const SERIES = {
  p50: '#8175ED',
  p99: '#F34F7C',
  sent: '#2E86D6',
  received: '#1FA391',
  outstanding: '#8175ED',
} as const;

// Fixed categorical order for comparing runs (validated: lightness, chroma,
// normal-vision and CVD checks pass; legends, tooltips and tables give the
// secondary encoding the CVD warning band requires).
export const RUN_COLORS = ['#6F63E0', '#1FA391', '#F34F7C', '#2E86D6', '#D18A0B', '#A0469A'];
