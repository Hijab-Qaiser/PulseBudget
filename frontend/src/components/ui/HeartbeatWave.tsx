import { motion, useReducedMotion } from 'framer-motion';
import { useId } from 'react';
import { cx } from '../../lib/cx';

/**
 * Decorative heartbeat line (brand motif). Purely visual: aria-hidden, no data.
 * `live` adds a soft travelling pulse while a real experiment is streaming.
 */
export function HeartbeatWave({ className, live = false, draw = true }: { className?: string; live?: boolean; draw?: boolean }) {
  const gid = useId();
  const still = useReducedMotion();
  const path = 'M0 60 H120 L140 60 L152 30 L166 92 L182 14 L198 78 L210 60 H300 L318 60 L328 44 L340 74 L350 60 H520';
  return (
    <svg viewBox="0 0 520 110" className={cx('pointer-events-none', className)} aria-hidden fill="none">
      <defs>
        <linearGradient id={gid} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#FF817C" stopOpacity="0" />
          <stop offset="0.25" stopColor="#FF817C" />
          <stop offset="0.6" stopColor="#F34F7C" />
          <stop offset="1" stopColor="#8175ED" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <path d={path} stroke="#F34F7C" strokeOpacity="0.08" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <motion.path
        d={path}
        stroke={`url(#${gid})`}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={draw && !still ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.6, ease: 'easeInOut' }}
      />
      {live && !still && (
        <motion.path
          d={path}
          stroke="#F34F7C"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray="0.08 0.92"
          initial={{ strokeDashoffset: 1 }}
          animate={{ strokeDashoffset: 0 }}
          transition={{ duration: 1.6, ease: 'linear', repeat: Infinity }}
          style={{ filter: 'drop-shadow(0 0 4px rgb(243 79 124 / 0.5))' }}
        />
      )}
    </svg>
  );
}

/** PulseBudget mark: a glass orb with a pulse trace cutting through it. */
export function BrandMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <span className={cx('relative grid place-items-center overflow-hidden rounded-[30%] text-white', className)} aria-hidden
      style={{ background: 'radial-gradient(120% 120% at 20% 10%, #ffb3a8 0%, #f34f7c 42%, #7a5ce6 100%)', boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.45), inset 0 -6px 12px rgb(61 47 168 / 0.35), 0 8px 18px -8px rgb(243 79 124 / 0.6)' }}>
      <span className="absolute inset-x-[12%] top-[6%] h-[38%] rounded-full bg-gradient-to-b from-white/55 to-white/0" />
      <svg viewBox="0 0 32 32" className="relative size-[62%]" fill="none">
        <defs>
          <linearGradient id={id} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.55" /><stop offset="0.5" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0.7" /></linearGradient>
        </defs>
        <path d="M2.5 17.5h6l2.6-7 4.2 13 3.2-9.5 1.7 3.5h9.3" stroke={`url(#${id})`} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
