import type { ReactNode } from 'react';

export interface TooltipRow {
  color?: string;
  label: string;
  value: ReactNode;
}

/** Shared tooltip body: values in text ink, colour only on the swatch. It floats, so it may cast a shadow. */
export function ChartTooltipCard({ title, subtitle, rows, footer }: { title: ReactNode; subtitle?: ReactNode; rows: TooltipRow[]; footer?: ReactNode }) {
  return (
    <div className="min-w-48 rounded-menu border border-line bg-sheet px-3 py-2.5 text-[13px] shadow-pop">
      <div className="text-[13.5px] font-semibold text-strong">{title}</div>
      {subtitle && <div className="mt-0.5 text-[13px] text-warn">{subtitle}</div>}
      <div className="mt-1.5 space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-1.5 text-muted">
              {r.color && <span className="size-2 rounded-[2px]" style={{ background: r.color }} aria-hidden />}
              {r.label}
            </span>
            <span className="tabular font-medium text-strong">{r.value}</span>
          </div>
        ))}
      </div>
      {footer && <div className="mt-2 border-t border-line pt-1.5 text-[13px] text-muted">{footer}</div>}
    </div>
  );
}
