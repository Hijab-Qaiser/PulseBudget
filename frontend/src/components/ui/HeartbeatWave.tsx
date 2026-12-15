import { cx } from '../../lib/cx';

/** PulseBudget mark: a pulse trace on a plain tile in the strongest ink. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cx('grid place-items-center rounded-[27%] bg-strong text-sheet', className)} aria-hidden>
      <svg viewBox="0 0 32 32" className="size-[70%]" fill="none">
        <path d="M4 17.5h5.5l2.6-7 4.2 13 3.2-9.5 1.7 3.5H28" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
