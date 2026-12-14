import { useMemo, useRef } from 'react';
import { motion, useReducedMotion, useSpring, useTransform } from 'framer-motion';
import { cx } from '../../lib/cx';

const PERIOD = 180;
const BASE = 120;

/** Deterministic pulse train (no randomness at render time): baseline + ECG-like spikes. */
function trainPath(amps: number[], y0: number, width: number) {
  let d = `M0 ${y0}`;
  for (let x = 0, k = 0; x < width; x += PERIOD, k++) {
    const a = amps[k % amps.length];
    d += ` L${x + 58} ${y0} L${x + 68} ${y0 - a * 0.18} L${x + 76} ${y0 + a * 0.22} L${x + 86} ${y0 - a} L${x + 97} ${y0 + a * 0.58} L${x + 106} ${y0 - a * 0.08} L${x + 116} ${y0} L${x + PERIOD} ${y0}`;
  }
  return d;
}

/**
 * Signature hero visual: three layered pulse trains drifting on glass and
 * leaning towards the pointer. Purely illustrative; it shows no measurement
 * and says so on screen.
 */
export function PulseField({ live = false, className }: { live?: boolean; className?: string }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const px = useSpring(0, { stiffness: 90, damping: 18 });
  const py = useSpring(0, { stiffness: 90, damping: 18 });
  const backX = useTransform(px, (v) => v * -14);
  const midX = useTransform(px, (v) => v * -26);
  const frontX = useTransform(px, (v) => v * -40);
  const amp = useTransform(py, (v) => 1 + v * -0.28);

  const width = PERIOD * 12;
  const paths = useMemo(() => ({
    back: trainPath([38, 24, 52, 30, 44, 20], BASE + 8, width),
    mid: trainPath([26, 46, 18, 40, 30, 54], BASE - 4, width),
    front: trainPath([58, 34, 72, 40, 64, 30], BASE, width),
  }), [width]);

  const onMove = (e: React.PointerEvent) => {
    if (reduce || !box.current) return;
    const r = box.current.getBoundingClientRect();
    px.set(((e.clientX - r.left) / r.width - 0.5) * 2);
    py.set(((e.clientY - r.top) / r.height - 0.5) * 2);
  };
  const reset = () => { px.set(0); py.set(0); };

  const drift = (seconds: number) => (reduce ? undefined : { animation: `pb-train ${seconds}s linear infinite` });

  return (
    <div ref={box} onPointerMove={onMove} onPointerLeave={reset} className={cx('overflow-hidden', className ?? 'relative')} aria-hidden>
      <style>{`@keyframes pb-train { from { transform: translateX(0) } to { transform: translateX(-${PERIOD * 2}px) } }`}</style>
      <svg viewBox="0 0 640 240" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="pf-front" x1="0" x2="1">
            <stop offset="0" stopColor="#ff8f88" stopOpacity="0" />
            <stop offset="0.25" stopColor="#ff8f88" />
            <stop offset="0.6" stopColor="#f34f7c" />
            <stop offset="1" stopColor="#7a5ce6" stopOpacity="0.15" />
          </linearGradient>
          <linearGradient id="pf-fade" x1="0" x2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.18" stopColor="#fff" />
            <stop offset="0.85" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="pf-mask"><rect width="640" height="240" fill="url(#pf-fade)" /></mask>
          <filter id="pf-glow" x="-10%" y="-40%" width="120%" height="180%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <pattern id="pf-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M32 0H0V32" fill="none" stroke="#5b45d6" strokeOpacity="0.07" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="640" height="240" fill="url(#pf-grid)" mask="url(#pf-mask)" />
        <g mask="url(#pf-mask)">
          <motion.g style={{ x: backX, scaleY: amp, originY: `${BASE}px` }}>
            <g style={drift(14)}>
              <path d={paths.back} stroke="#8a7cf0" strokeOpacity="0.35" strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" fill="none" />
            </g>
          </motion.g>
          <motion.g style={{ x: midX, scaleY: amp, originY: `${BASE}px` }}>
            <g style={drift(10)}>
              <path d={paths.mid} stroke="#2fb8a5" strokeOpacity="0.55" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" fill="none" strokeDasharray="2 5" />
            </g>
          </motion.g>
          <motion.g style={{ x: frontX, scaleY: amp, originY: `${BASE}px` }}>
            <g style={drift(live ? 4 : 7)}>
              <path d={paths.front} stroke="#f34f7c" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" fill="none" filter="url(#pf-glow)" />
            </g>
          </motion.g>
        </g>
      </svg>
    </div>
  );
}
