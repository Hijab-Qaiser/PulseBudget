import { Fragment, useId, useState, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { InfoTip } from './InfoTip';

// --- Segmented control (radiogroup) -----------------------------------------

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

/** A switch between views: plain words split by thin dividers, the chosen one in the strongest ink. No box. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, className, size = 'md' }: {
  label: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}) {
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
      className={cx('inline-flex items-center', size === 'sm' ? 'gap-2.5 text-[13.5px]' : 'gap-3 text-[14px]', disabled && 'opacity-60', className)}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      }}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <Fragment key={o.value}>
            {i > 0 && <span className="h-3.5 w-px shrink-0 bg-line-strong" aria-hidden />}
            <button
              type="button"
              role="radio"
              aria-checked={active}
              title={o.title}
              tabIndex={active ? 0 : -1}
              disabled={disabled || o.disabled}
              onClick={() => onChange(o.value)}
              className={cx(
                'inline-flex h-[29px] items-center gap-1.5 rounded-[4px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                active ? 'text-strong' : 'text-quiet hover:text-ink',
              )}
            >
              {o.label}
            </button>
          </Fragment>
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
        <label htmlFor={id} className="text-[13.5px] font-medium text-strong">{label}</label>
        {description && <p className="mt-0.5 text-[13px] leading-snug text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-strong' : 'bg-line-strong',
        )}
      >
        <span
          className={cx('absolute top-0.5 left-0.5 size-4 rounded-full bg-sheet transition-transform duration-150 ease-[cubic-bezier(.2,0,0,1)]', checked && 'translate-x-4')}
          aria-hidden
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
          <label htmlFor={id} className="text-[13.5px] font-medium text-strong">{label}</label>
          {help && <InfoTip label={`About ${label}`}>{help}</InfoTip>}
        </div>
        <div className={cx(
          'flex h-[29px] w-[144px] shrink-0 items-center rounded-ctl border bg-sheet pr-2.5 transition-colors focus-within:border-strong',
          error ? 'border-bad' : 'border-line-strong',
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
            className="tabular min-w-0 flex-1 bg-transparent pl-2.5 text-right text-[13.5px] text-strong outline-none disabled:opacity-50"
          />
          <span className="ml-1.5 w-[50px] shrink-0 text-[13px] whitespace-nowrap text-quiet" aria-hidden={!unit}>{unit}</span>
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
      <div className="flex justify-between text-[13px] text-quiet">
        <span>{min.toLocaleString('en-US')}</span>
        <span>{trackMax.toLocaleString('en-US')}{trackMax < max ? '+' : ''}</span>
      </div>
      {(error || warning) && (
        <p id={msgId} className={cx('mt-1.5 flex items-start gap-1 text-[13px] leading-snug', error ? 'text-bad' : 'text-warn')} role={error ? 'alert' : undefined}>
          {error ?? warning}
        </p>
      )}
    </div>
  );
}

// --- Progress bar -------------------------------------------------------------

/** A thin line of progress. It reads as what it is: a track, and how much of it is done. */
export function ProgressBar({ value, label, indeterminate, tone = 'brand' }: {
  value: number | null;
  label: string;
  indeterminate?: boolean;
  tone?: 'brand' | 'data' | 'muted' | 'warn';
}) {
  const pct = value === null ? 0 : Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate || value === null ? undefined : Math.round(pct)}
      className="relative h-[3px] w-full overflow-hidden rounded-full bg-line-strong"
    >
      {indeterminate ? (
        <div className="absolute inset-y-0 w-1/3 animate-slide rounded-full bg-muted" />
      ) : (
        <div
          className={cx('h-full origin-left rounded-full transition-transform duration-[440ms] ease-[cubic-bezier(.4,0,.2,1)]', tone === 'warn' ? 'bg-warn' : tone === 'muted' ? 'bg-quiet' : 'bg-strong')}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      )}
    </div>
  );
}
