import type { ReactNode } from 'react';
import { useArrive } from '../../motion/presence';
import { cx } from '../../lib/cx';

/**
 * The page's top row: title on the left, its controls on the same row. It is
 * part of the frame, so on a page change it holds still and only comes up in
 * opacity ([data-hold]).
 */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header data-hold className="flex min-h-[33px] flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.02em] text-strong">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>}
    </header>
  );
}

/**
 * Page body. `fit` pages fill the sheet on wide screens with no page scroll
 * (their panels scroll inside themselves); the others scroll in the sheet.
 */
export function Page({ children, fit, className }: { children: ReactNode; fit?: boolean; className?: string }) {
  const ref = useArrive<HTMLDivElement>();
  return (
    <div ref={ref} className={cx('flex min-h-full flex-col gap-4 p-4 sm:p-6', fit && 'xl:h-full xl:min-h-[720px]', className)}>
      {children}
    </div>
  );
}

/** A thin vertical divider between controls in a header row. */
export function Divider({ className }: { className?: string }) {
  return <span className={cx('hidden h-4 w-px shrink-0 bg-line-strong sm:block', className)} aria-hidden />;
}
