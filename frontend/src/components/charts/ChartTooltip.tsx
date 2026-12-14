import type { ReactNode } from 'react';

export interface TooltipRow {
  color?: string;
  label: string;
  value: ReactNode;
}

/** Shared tooltip body: values in text ink, colour only on the swatch. */
export function ChartTooltipCard({ title, subtitle, rows, footer }: { title: ReactNode; subtitle?: ReactNode; rows: TooltipRow[]; footer?: ReactNode }) {
  return (
    <div className="min-w-52 rounded-2xl bg-white/78 px-4 py-3 text-[12.5px] shadow-[inset_0_1px_0_#fff,0_0_0_1px_rgb(255_255_255/0.8),0_18px_40px_-14px_rgb(55_36_92/0.35)] backdrop-blur-xl">
      <div className="font-display text-[13px] font-semibold tracking-[-0.01em] text-plum">{title}</div>
      {subtitle && <div className="mt-0.5 text-[11.5px] font-medium text-gold-800">{subtitle}</div>}
      <div className="mt-2 space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-1.5 text-muted">
              {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} aria-hidden />}
              {r.label}
            </span>
            <span className="tabular font-mono font-medium text-plum">{r.value}</span>
          </div>
        ))}
      </div>
      {footer && <div className="mt-2.5 border-t border-plum/[0.07] pt-2 text-[11.5px] text-muted">{footer}</div>}
    </div>
  );
}
