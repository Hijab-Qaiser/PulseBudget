import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ExperimentConfig, Pacing, Pattern } from '../../api/types';
import { FIELD_SPECS, expectedPulses, targetAverageRate, type ValidationResult } from '../../lib/experimentConfig';
import { fmtCompact, fmtRate } from '../../lib/format';
import { leave, MK, mkTo } from '../../motion/kit';
import { usePresence } from '../../motion/presence';
import { Segmented, SliderField, Toggle } from '../ui/Controls';
import { InfoTip } from '../ui/InfoTip';
import { SectionLabel } from '../ui/Card';
import { cx } from '../../lib/cx';

type NumKey = keyof typeof FIELD_SPECS;

interface ConfigFormProps {
  name: string;
  onNameChange: (v: string) => void;
  config: ExperimentConfig;
  onChange: (patch: Partial<ExperimentConfig>) => void;
  validation: ValidationResult;
  serverErrors: Partial<Record<string, string>>;
  disabled?: boolean;
}

/** Fields that join the form settle in from just above; they leave first and quickly. Starts from where it is, so a change of mind turns round. */
function Reveal({ open, id, className, children }: { open: boolean; id?: string; className?: string; children: ReactNode }) {
  const { mounted, ref } = usePresence<HTMLDivElement>(
    open,
    (el) => mkTo(el, { opacity: '1', transform: 'none' }, { duration: 260, easing: MK.out }, el.getAnimations().length ? undefined : { opacity: '0', transform: 'translateY(-4px)' }),
    (el) => leave([el]),
  );
  return mounted ? <div ref={ref} id={id} className={className}>{children}</div> : null;
}

const FIELDS = 'grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2';

export function ConfigForm({ name, onNameChange, config, onChange, validation, serverErrors, disabled }: ConfigFormProps) {
  const [advanced, setAdvanced] = useState(false);

  const field = (key: NumKey, extra: { sliderMax?: number } = {}) => {
    const spec = FIELD_SPECS[key];
    return (
      <SliderField
        key={key}
        name={key}
        label={spec.label}
        unit={spec.unit}
        help={<>{spec.help} <span className="opacity-70">Accepted: {spec.min.toLocaleString('en-US')}–{spec.max.toLocaleString('en-US')}{spec.softMax ? `; default backend limit ${spec.softMax.toLocaleString('en-US')}` : ''}.</span></>}
        value={config[key] as number | null}
        onChange={(v) => onChange({ [key]: v } as Partial<ExperimentConfig>)}
        min={spec.min}
        max={spec.max}
        sliderMax={extra.sliderMax ?? spec.softMax}
        log={spec.log}
        integer={spec.integer}
        error={serverErrors[key] ?? validation.errors[key]}
        warning={validation.warnings[key]}
        disabled={disabled}
      />
    );
  };

  const nameError = serverErrors.name ?? (name.trim().length === 0 ? 'Give the experiment a name.' : name.length > 120 ? 'At most 120 characters.' : undefined);
  const poolEnabled = config.pool_size > 0;

  return (
    <div className="space-y-5 [&>*+*]:border-t [&>*+*]:border-line [&>*+*]:pt-5">
      <div>
        <label htmlFor="exp-name" className="text-[13.5px] font-medium text-strong">Experiment name</label>
        <input
          id="exp-name"
          value={name}
          maxLength={120}
          disabled={disabled}
          aria-invalid={!!nameError || undefined}
          onChange={(e) => onNameChange(e.target.value)}
          className={cx(
            'mt-1.5 h-[33px] w-full rounded-ctl border bg-sheet px-3 text-[14px] text-strong outline-none transition-colors focus:border-strong disabled:opacity-60',
            nameError ? 'border-bad' : 'border-line-strong',
          )}
        />
        {nameError && <p className="mt-1.5 text-[13px] text-bad" role="alert">{nameError}</p>}
      </div>

      <fieldset>
        <SectionLabel
          action={
            <span className="flex items-center gap-2">
              <InfoTip label="About stress patterns">Constant: evenly spaced pulses. Burst: groups of back-to-back pulses spaced to keep the average rate. Ramp: rate changes linearly from the start rate to the end rate.</InfoTip>
              <Segmented<Pattern>
                label="Stress pattern"
                size="sm"
                value={config.pattern}
                disabled={disabled}
                onChange={(p) => onChange({ pattern: p, ramp_start_rate: p === 'ramp' ? (config.ramp_start_rate ?? Math.max(1, Math.round(config.rate / 10))) : config.ramp_start_rate })}
                options={[
                  { value: 'constant', label: 'Constant' },
                  { value: 'burst', label: 'Burst' },
                  { value: 'ramp', label: 'Ramp' },
                ]}
              />
            </span>
          }
        >
          Load profile
        </SectionLabel>
        <div className={cx(FIELDS, 'mt-3')}>
          {config.pattern === 'ramp' && field('ramp_start_rate')}
          {field('rate')}
          {config.pattern === 'burst' && field('burst_size', { sliderMax: 1000 })}
          {field('duration_ms')}
        </div>
        <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted">
          <span>Average target <strong className="tabular font-medium text-strong">{fmtRate(targetAverageRate(config))}</strong></span>
          <span>Expected <strong className="tabular font-medium text-strong">{fmtCompact(Number.isFinite(expectedPulses(config)) ? expectedPulses(config) : null)}</strong> pulses</span>
          {validation.errors.config && <span className="text-bad">{validation.errors.config}</span>}
        </p>
      </fieldset>

      <fieldset>
        <SectionLabel>Timing &amp; delivery</SectionLabel>
        <div className={cx(FIELDS, 'mt-3')}>
          {field('pulse_priority')}
          {field('receiver_delay_us', { sliderMax: 10000 })}
          {field('drain_timeout_ms', { sliderMax: 10000 })}
          {field('deadline_us', { sliderMax: 100000 })}
        </div>
      </fieldset>

      <fieldset>
        <Toggle
          label="Private pulse pool"
          checked={poolEnabled}
          disabled={disabled}
          onChange={(on) => onChange(on ? { pool_size: config.pool_size || 512 } : { pool_size: 0, pool_rearm: 0 })}
          description="ChannelCreatePulsePool with an explicit exhaustion notification; the default SIGKILL policy is never used."
        />
        <Reveal open={poolEnabled} className={cx(FIELDS, 'pt-5')}>
          {field('pool_size', { sliderMax: 100000 })}
          {field('pool_rearm', { sliderMax: Math.max(1, config.pool_size + 1) })}
        </Reveal>
      </fieldset>

      <div>
        <button
          type="button"
          onClick={() => setAdvanced((v) => !v)}
          aria-expanded={advanced}
          aria-controls="advanced-settings"
          className="group flex w-full items-start justify-between gap-3 rounded-[4px] text-left"
        >
          <span className="min-w-0">
            <span className="block text-[13.5px] font-medium text-strong">Advanced engine settings</span>
            {!advanced && (
              <span className="tabular mt-0.5 block text-[13px] leading-snug text-muted">
                {config.pacing} pacing · {config.fixed_priority ? 'fixed' : 'inherited'} priority · sender P{config.sender_thread_priority} · receiver P{config.receiver_thread_priority} · interval {config.interval_ms} ms · {config.sample_limit} samples
              </span>
            )}
          </span>
          <ChevronDown className={cx('mt-0.5 size-4 shrink-0 text-quiet transition-[transform,color] group-hover:text-strong', advanced && 'rotate-180')} strokeWidth={1.75} aria-hidden />
        </button>
        <Reveal open={advanced} id="advanced-settings" className="space-y-5 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[13.5px] font-medium text-strong">Sender pacing</span>
              <InfoTip label="About pacing">sleep: clock_nanosleep between sends (low CPU). spin: busy-wait for tighter timing (uses a CPU while waiting).</InfoTip>
            </div>
            <Segmented<Pacing>
              label="Sender pacing"
              size="sm"
              value={config.pacing}
              disabled={disabled}
              onChange={(p) => onChange({ pacing: p })}
              options={[{ value: 'sleep', label: 'Sleep' }, { value: 'spin', label: 'Spin' }]}
            />
          </div>
          <Toggle
            label="Fixed-priority channel"
            checked={config.fixed_priority}
            disabled={disabled}
            onChange={(v) => onChange({ fixed_priority: v })}
            description="Creates the channel with _NTO_CHF_FIXED_PRIORITY (receiver does not inherit pulse priority)."
          />
          <div className={FIELDS}>
            {field('sender_thread_priority')}
            {field('receiver_thread_priority')}
            {field('receive_timeout_ms')}
            {field('interval_ms', { sliderMax: 2000 })}
            {field('max_pulses')}
            {field('max_outstanding', { sliderMax: 200000 })}
            {field('eagain_abort', { sliderMax: 100000 })}
            {field('sample_limit')}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
