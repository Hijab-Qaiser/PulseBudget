import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { QnxStatusChip } from './QnxIndicator';
import { EASE_OUT } from '../../lib/motion';

interface TopBarProps {
  title: string;
  description?: string;
  /** Mono index shown above the title, e.g. "01 — Overview". */
  eyebrow?: string;
  /** Data-source indicator for what this page is currently showing. */
  dataSource?: ReactNode;
  action?: ReactNode;
}

/** Editorial page header: index eyebrow, large display title, status cluster. */
export function TopBar({ title, description, eyebrow, dataSource, action }: TopBarProps) {
  const reduce = useReducedMotion();
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 lg:mb-9">
      <motion.div
        className="min-w-0"
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.08 }}
      >
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-[32px] leading-[1.05] font-bold tracking-[-0.04em] text-plum sm:text-[40px] xl:text-[46px]">{title}</h1>
        {description && <p className="mt-2.5 max-w-xl text-[15px] leading-relaxed text-muted">{description}</p>}
      </motion.div>
      <div className="flex flex-wrap items-center gap-2">
        <QnxStatusChip />
        {dataSource}
        {action}
      </div>
    </header>
  );
}
