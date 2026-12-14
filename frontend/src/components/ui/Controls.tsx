import { useId, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cx } from '../../lib/cx';
import { InfoTip } from './InfoTip';

// --- Segmented control (radiogroup) -----------------------------------------

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

export function Segmented<T extends string>({ label, value, options, onChange, disabled, className, size = 'md' }: {
  label: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const group = useId();
  const move = (dir: 1 | -1) => {
    const enabled = options.filter((o) => !o.disabled);
    const i = enabled.findIndex((o) => o.value === value);
    const next = enabled[(i + dir + enabled.length) % enabled.length];
    if (next) onChange(next.value);
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx('inline-flex rounded-full bg-plum/[0.05] p-[3px] shadow-[inset_0_1px_2px_rgb(32_26_53/0.06)] ring-1 ring-white/70', disabled && 'opacity-60', className)}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={o.title}
            tabIndex={active ? 0 : -1}
            disabled={disabled || o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'press relative flex-1 rounded-full font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              size === 'sm' ? 'h-7 px-3 text-[12.5px]' : 'h-9 px-4 text-[13.5px]',
              active ? 'text-plum' : 'text-muted hover:text-plum',
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${group}`}
                className="absolute inset-0 rounded-full bg-white shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(32_26_53/0.1),0_4px_12px_-4px_rgb(91_69_214/0.25)]"
                transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                aria-hidden
              />
            )}
            <span className="relative inline-flex items-center gap-1.5">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// --- Switch -----------------------------------------------------------------

export function Toggle({ checked, onChange, label, description, disabled }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <label htmlFor={id} className="text-[13px] font-medium text-plum">{label}</label>
        {description && <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-rose' : 'bg-plum/15',
        )}
      >
        <motion.span
          className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-[0_1px_3px_rgb(32_26_53/0.25)]"
          animate={{ x: checked ? 20 : 0 }}
          transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        />
      </button>
    </div>
  );
}

// --- Slider + numeric input -------------------------------------------------

const STEPS = 1000;

function toSlider(v: number, min: number, max: number, log: boolean): number {
  if (!Number.isFinite(v)) return 0;
  const c = Math.min(Math.max(v, min), max);
  if (!log) return ((c - min) / (max - min || 1)) * STEPS;
  const lo = Math.log10(min + 1);
  const hi = Math.log10(max + 1);
  return ((Math.log10(c + 1) - lo) / (hi - lo || 1)) * STEPS;
}

function fromSlider(s: number, min: number, max: number, log: boolean, integer: boolean): number {
  let v: number;
  if (!log) v = min + (s / STEPS) * (max - min);
  else {
    const lo = Math.log10(min + 1);
    const hi = Math.log10(max + 1);
    v = 10 ** (lo + (s / STEPS) * (hi - lo)) - 1;
  }
  // Round to 2 significant-ish digits on log sliders so values stay readable.
  if (log && v > 100) {
    const mag = 10 ** (Math.floor(Math.log10(v)) - 1);
    v = Math.round(v / mag) * mag;
  }
  v = Math.min(Math.max(v, min), max);
  return integer ? Math.round(v) : Math.round(v * 100) / 100;
}

export interface SliderFieldProps {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min: number;
  max: number;
  /** Upper end of the slider track (inputs still accept up to `max`). */
  sliderMax?: number;
  unit?: string;
  help?: ReactNode;
  log?: boolean;
  integer?: boolean;
  error?: string;
  warning?: string;
  disabled?: boolean;
  name: string;
}

export function SliderField({ label, value, onChange, min, max, sliderMax, unit, help, log = false, integer = true, error, warning, disabled, name }: SliderFieldProps) {
  const id = useId();
  const msgId = `${id}-msg`;
  const trackMax = Math.min(sliderMax ?? max, max);
  const [text, setText] = useState(value === null ? '' : String(value));
  const [synced, setSynced] = useState(value);

  // Keep the text box in sync when the value changes from outside (slider, preset),
  // without clobbering in-progress typing such as "1." (adjust-state-during-render pattern).
  if (value !== synced) {
    setSynced(value);
    if (!(text !== '' && Number(text) === value)) setText(value === null ? '' : String(value));
  }

  const pos = toSlider(value ?? min, min, trackMax, log);
  const fill = `${(pos / STEPS) * 100}%`;

  return (
    <div className="group">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <label htmlFor={id} className="text-[13px] font-medium text-plum">{label}</label>
          {help && <InfoTip label={`About ${label}`}>{help}</InfoTip>}
        </div>
        <div className={cx(
          'flex h-8 w-[144px] shrink-0 items-center rounded-lg border bg-card pr-2.5 transition-[border-color,box-shadow] focus-within:border-rose focus-within:ring-2 focus-within:ring-rose/15',
          error ? 'border-rose' : 'border-line hover:border-plum/20',
        )}>
          <input
            id={id}
            name={name}
            type="number"
            inputMode={integer ? 'numeric' : 'decimal'}
            min={min}
            max={max}
            step={integer ? 1 : 'any'}
            value={text}
            disabled={disabled}
            aria-invalid={!!error || undefined}
            aria-describedby={error || warning ? msgId : undefined}
            onChange={(e) => {
              setText(e.target.value);
              onChange(e.target.value === '' ? null : Number(e.target.value));
            }}
            className="tabular min-w-0 flex-1 bg-transparent pl-2.5 text-right font-mono text-[13px] text-plum outline-none disabled:opacity-50"
          />
          <span className="ml-1.5 w-[50px] shrink-0 text-[11.5px] whitespace-nowrap text-subtle" aria-hidden={!unit}>{unit}</span>
        </div>
      </div>
      <input
        type="range"
        aria-label={`${label} slider`}
        min={0}
        max={STEPS}
        step={1}
        value={pos}
        disabled={disabled}
        style={{ ['--fill' as string]: fill }}
        onChange={(e) => onChange(fromSlider(Number(e.target.value), min, trackMax, log, integer))}
        className="pb-range w-full"
      />
      <div className="flex justify-between font-mono text-[10.5px] text-subtle">
        <span>{min.toLocaleString('en-US')}</span>
        <span>{trackMax.toLocaleString('en-US')}{trackMax < max ? '+' : ''}</span>
      </div>
      {(error || warning) && (
        <p id={msgId} className={cx('mt-1.5 flex items-start gap-1 text-[12px] leading-snug', error ? 'text-rose-700' : 'text-gold-800')} role={error ? 'alert' : undefined}>
          {error ?? warning}
        </p>
      )}
    </div>
  );
}

// --- Progress bar -------------------------------------------------------------

export function ProgressBar({ value, label, indeterminate, tone = 'brand', inverse = false }: {
  value: number | null;
  label: string;
  indeterminate?: boolean;
  tone?: 'brand' | 'data' | 'muted' | 'warn';
  /** For dark (ink) surfaces. */
  inverse?: boolean;
}) {
  const pct = value === null ? 0 : Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate || value === null ? undefined : Math.round(pct)}
      className={cx('relative w-full overflow-hidden rounded-full', inverse ? 'h-2.5 bg-white/15 shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)]' : 'h-2 bg-plum/[0.07]')}
    >
      {indeterminate ? (
        // Distinct keys: without them React reuses this element for the determinate
        // bar and the leftover translateX shifts the fill off its true position.
        <motion.div
          key="indeterminate"
          className={cx('absolute inset-y-0 w-1/3 rounded-full', inverse ? 'bg-white/60' : 'bg-sky/70')}
          animate={{ x: ['-100%', '300%'] }}
          transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
        />
      ) : (
        <motion.div
          key="determinate"
          className={cx(
            'h-full rounded-full',
            inverse
              ? tone === 'warn' ? 'bg-gold' : tone === 'data' ? 'bg-gradient-to-r from-[#7ff0dc] to-[#c8fff4]' : 'bg-gradient-to-r from-[#ffb3a6] via-white to-white shadow-[0_0_12px_rgb(255_255_255/0.6)]'
              : tone === 'brand' ? 'bg-rose' : tone === 'data' ? 'bg-mint' : tone === 'warn' ? 'bg-gold' : 'bg-muted/40',
          )}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
        />
      )}
    </div>
  );
}
