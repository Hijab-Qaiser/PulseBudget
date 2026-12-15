import { useLayoutEffect, useRef } from 'react';
import { EASE } from '../../motion/kit';
import { still } from '../../motion/presence';

export interface RiseBarProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  /** Place in the row: each column starts 12 ms after the one before. */
  index?: number;
}

/**
 * A chart column that rises from the baseline when it joins the chart (the
 * kit's riseBars: scaleY 0 to 1, 480 ms, 12 ms apart). Pass as a Recharts
 * <Bar shape>, with the chart's own animation switched off.
 */
export function RiseBar({ x, y, width, height, fill, index = 0 }: RiseBarProps) {
  const ref = useRef<SVGPathElement>(null);
  const drawn = [x, y, width, height].every((v) => typeof v === 'number' && Number.isFinite(v)) && (height as number) > 0 && (width as number) > 0;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !drawn || still()) return;
    el.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 480, delay: Math.min(index, 48) * 12, easing: EASE, fill: 'backwards' });
  }, [drawn, index]);

  if (!drawn) return null;
  const [bx, by, w, h] = [x as number, y as number, width as number, height as number];
  const r = Math.min(2, w / 2, h);
  return (
    <path
      ref={ref}
      d={`M${bx},${by + h}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + w - r}Q${bx + w},${by} ${bx + w},${by + r}V${by + h}Z`}
      fill={fill}
      style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}
    />
  );
}
