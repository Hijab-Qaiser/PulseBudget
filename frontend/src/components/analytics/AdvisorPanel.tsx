import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, Lightbulb } from 'lucide-react';
import type { AdvisorReport, ExperimentConfig, Recommendation, Severity } from '../../api/types';
import { fmtRate } from '../../lib/format';
import { cx } from '../../lib/cx';
import type { ApiError } from '../../api/client';
import { Button } from '../ui/Button';
import { ErrorState, SkeletonRows } from '../ui/States';

const SEVERITY: Record<Severity, { label: string; bar: string; chip: string }> = {
  high: { label: 'High', bar: 'bg-rose', chip: 'bg-rose-50 text-rose-700 ring-rose/25' },
  medium: { label: 'Medium', bar: 'bg-gold', chip: 'bg-gold-50 text-gold-800 ring-gold/40' },
  low: { label: 'Low', bar: 'bg-sky', chip: 'bg-sky-50 text-sky-700 ring-sky/25' },
  info: { label: 'Info', bar: 'bg-lavender/60', chip: 'bg-lavender-50 text-lavender-700 ring-lavender/20' },
};
const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

function evidenceValue(v: unknown): string {
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 3 });
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function Chip({ children, className }: { children: React.ReactNode; className: string }) {
  return <span className={cx('inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium ring-1 ring-inset', className)}>{children}</span>;
}

function RecommendationCard({ rec, onApply, applyLabel, applyDisabled }: {
  rec: Recommendation;
  onApply?: (c: Partial<ExperimentConfig>) => void;
  applyLabel: string;
  applyDisabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sev = SEVERITY[rec.severity];
  return (
    <motion.li layout="position" className="relative overflow-hidden rounded-2xl bg-white/80 pl-5 shadow-[inset_0_1px_0_#fff,0_8px_24px_-18px_rgb(55_36_92/0.35)] ring-1 ring-plum/[0.07]">
      <span className={cx('absolute top-3 bottom-3 left-2 w-[3px] rounded-full', sev.bar)} aria-hidden />
      <div className="py-3 pr-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip className={sev.chip}>{sev.label} severity</Chip>
          <Chip className="bg-plum/[0.04] text-muted ring-transparent">{rec.category.replace(/_/g, ' ')}</Chip>
          <Chip className="bg-plum/[0.04] text-muted ring-transparent">confidence {rec.confidence}</Chip>
        </div>
        <p className="mt-2 text-[14px] font-semibold text-plum">{rec.title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-plum/80">{rec.recommendation}</p>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-2 inline-flex items-center gap-1 rounded-md text-[12.5px] font-medium text-lavender-700 hover:underline"
        >
          Evidence and reasoning <ChevronDown className={cx('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
              <div className="mt-2 space-y-2 text-[12.5px] leading-relaxed">
                {rec.evidence.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Evidence">
                    {rec.evidence.map((e, i) => (
                      <li key={`${e.metric}-${i}`} className="rounded-md bg-cream px-2 py-1 font-mono text-[11.5px] text-plum">
                        {e.metric} = {evidenceValue(e.value)}
                        {e.threshold !== undefined && e.threshold !== null && <span className="text-muted"> (threshold {evidenceValue(e.threshold)})</span>}
                        <span className="ml-1 text-subtle">[{e.source}]</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p><span className="font-medium text-plum">Reasoning:</span> <span className="text-muted">{rec.reasoning}</span></p>
                <p><span className="font-medium text-plum">Limitations:</span> <span className="text-muted">{rec.limitations}</span></p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {rec.suggested_config && onApply && (
          <Button size="sm" variant="soft" icon={Lightbulb} className="mt-3" disabled={applyDisabled} onClick={() => onApply(rec.suggested_config!)}>
            {applyLabel}
          </Button>
        )}
      </div>
    </motion.li>
  );
}

/** Decorative motif: concentric rule rings. Not data; hidden from assistive tech. */
function RuleRings() {
  const reduce = useReducedMotion();
  const ring = (r: number, dash: string, dur: number, dir: 1 | -1, opacity: number) => (
    <motion.circle
      cx="100" cy="100" r={r} fill="none" stroke="#fff" strokeOpacity={opacity} strokeWidth="1.2" strokeDasharray={dash}
      style={{ originX: '100px', originY: '100px' }}
      animate={reduce ? undefined : { rotate: 360 * dir }}
      transition={{ duration: dur, repeat: Infinity, ease: 'linear' }}
    />
  );
  return (
    <svg viewBox="0 0 200 200" className="pointer-events-none absolute -right-20 -bottom-20 size-72" aria-hidden>
      {ring(92, '2 7', 90, 1, 0.28)}
      {ring(70, '18 10', 70, -1, 0.22)}
      {ring(48, '1 5', 50, 1, 0.35)}
      <circle cx="100" cy="100" r="5" fill="#fff" fillOpacity="0.8" />
      <circle cx="100" cy="100" r="14" fill="none" stroke="#ffb3c6" strokeOpacity="0.6" />
    </svg>
  );
}

/**
 * The backend's deterministic, rule-based recommendations. Nothing here is
 * generated by a language model; every item carries its evidence.
 */
export function AdvisorPanel({ advisor, loading, error, onApply, applyLabel = 'Load suggested configuration', applyDisabled, limit, showRange = true }: {
  advisor: AdvisorReport | null;
  loading: boolean;
  error: ApiError | null;
  onApply?: (c: Partial<ExperimentConfig>) => void;
  applyLabel?: string;
  applyDisabled?: boolean;
  limit?: number;
  showRange?: boolean;
}) {
  const sorted = advisor ? [...advisor.recommendations].sort((a, b) => RANK[a.severity] - RANK[b.severity]) : [];
  const recs = limit ? sorted.slice(0, limit) : sorted;
  const range = advisor?.operating_range;
  return (
    <section aria-label="Smart Advisor" className="glass relative overflow-hidden rounded-[var(--radius-panel)] p-2">
      <div className="grid gap-2 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="glass-ink relative overflow-hidden rounded-[1.4rem] p-6 text-white">
          <RuleRings />
          <p className="eyebrow relative !text-white/65">SMART ADVISOR{advisor ? ` · RULES v${advisor.advisor_version}` : ''}</p>
          <h3 className="relative mt-2 text-[24px] leading-tight font-bold tracking-[-0.03em]">What the evidence suggests</h3>
          <p className="relative mt-2 text-[13px] leading-relaxed text-white/75">Deterministic, rule-based analysis of measured evidence · not generative AI</p>
          {showRange && range && !loading && !error && (
            <div className="relative mt-5 rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur-sm">
              <p className="text-[12px] font-semibold text-white/85">Observed operating range</p>
              <dl className="mt-2.5 grid grid-cols-3 gap-3">
                <div><dt className="text-[11.5px] text-white/65">Highest passing rate</dt><dd className="tabular mt-0.5 font-mono text-[14px] font-medium text-[#9ff5e3]">{fmtRate(range.highest_passing_rate)}</dd></div>
                <div><dt className="text-[11.5px] text-white/65">Lowest failing rate</dt><dd className="tabular mt-0.5 font-mono text-[14px] font-medium text-[#ffc2d1]">{range.lowest_failing_rate != null ? fmtRate(range.lowest_failing_rate) : 'none yet'}</dd></div>
                <div><dt className="text-[11.5px] text-white/65">Comparable runs</dt><dd className="tabular mt-0.5 font-mono text-[14px] font-medium">{range.comparable_experiments}</dd></div>
              </dl>
              <p className="mt-3 text-[12px] leading-relaxed text-white/75">{range.statement}</p>
            </div>
          )}
        </div>

        <div className="min-w-0 p-3 sm:p-4">
          {loading ? (
            <SkeletonRows rows={3} />
          ) : error ? (
            <ErrorState error={error} title="Advisor unavailable" />
          ) : !advisor ? null : (
            <>
              {recs.length === 0 ? (
                <p className="rounded-2xl bg-white/70 px-4 py-3 text-[13px] text-muted ring-1 ring-plum/[0.06]">No rule was triggered for this run.</p>
              ) : (
                <ul className="space-y-2.5">{recs.map((r) => <RecommendationCard key={r.id} rec={r} onApply={onApply} applyLabel={applyLabel} applyDisabled={applyDisabled} />)}</ul>
              )}
              {sorted.length > recs.length && <p className="mt-2 text-[12px] text-muted">+{sorted.length - recs.length} more in Intelligence & Analytics and the full report.</p>}
              <p className="mt-4 text-[11.5px] leading-relaxed text-subtle">{advisor.disclaimer}</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
