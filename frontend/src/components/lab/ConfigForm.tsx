import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Settings2 } from 'lucide-react';
import type { ExperimentConfig, Pacing, Pattern } from '../../api/types';
import { FIELD_SPECS, expectedPulses, targetAverageRate, type ValidationResult } from '../../lib/experimentConfig';
import { fmtCompact, fmtRate } from '../../lib/format';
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
    <div className="space-y-7">
      <div>
        <label htmlFor="exp-name" className="text-[13px] font-medium text-plum">Experiment name</label>
        <input
          id="exp-name"
          value={name}
          maxLength={120}
          disabled={disabled}
          aria-invalid={!!nameError || undefined}
          onChange={(e) => onNameChange(e.target.value)}
          className={cx(
            'mt-1.5 h-10 w-full rounded-xl border bg-card px-3.5 text-[14px] text-plum outline-none transition-[border-color,box-shadow] focus:border-rose focus:ring-2 focus:ring-rose/15 disabled:opacity-60',
            nameError ? 'border-rose' : 'border-line hover:border-plum/20',
          )}
        />
        {nameError && <p className="mt-1.5 text-[12px] text-rose-700" role="alert">{nameError}</p>}
      </div>

      <fieldset>
        <SectionLabel>Load profile</SectionLabel>
        <div className="mb-5">
          <div className="mb-1.5 flex items-center gap-1.5">
            <span id="pattern-label" className="text-[13px] font-medium text-plum">Stress pattern</span>
            <InfoTip label="About stress patterns">Constant: evenly spaced pulses. Burst: groups of back-to-back pulses spaced to keep the average rate. Ramp: rate changes linearly from the start rate to the end rate.</InfoTip>
          </div>
          <Segmented<Pattern>
            label="Stress pattern"
            value={config.pattern}
            disabled={disabled}
            className="w-full"
            onChange={(p) => onChange({ pattern: p, ramp_start_rate: p === 'ramp' ? (config.ramp_start_rate ?? Math.max(1, Math.round(config.rate / 10))) : config.ramp_start_rate })}
            options={[
              { value: 'constant', label: 'Constant' },
              { value: 'burst', label: 'Burst' },
              { value: 'ramp', label: 'Ramp' },
            ]}
          />
        </div>
        <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
          {config.pattern === 'ramp' && field('ramp_start_rate')}
          {field('rate')}
          {config.pattern === 'burst' && field('burst_size', { sliderMax: 1000 })}
          {field('duration_ms')}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-plum/[0.035] px-3.5 py-2.5 text-[12.5px] text-muted">
          <span>Average target <strong className="tabular font-mono font-medium text-plum">{fmtRate(targetAverageRate(config))}</strong></span>
          <span>Expected <strong className="tabular font-mono font-medium text-plum">{fmtCompact(Number.isFinite(expectedPulses(config)) ? expectedPulses(config) : null)}</strong> pulses</span>
          {validation.errors.config && <span className="text-rose-700">{validation.errors.config}</span>}
        </div>
      </fieldset>

      <fieldset>
        <SectionLabel>Timing &amp; delivery</SectionLabel>
        <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
          {field('pulse_priority')}
          {field('receiver_delay_us', { sliderMax: 10000 })}
          {field('drain_timeout_ms', { sliderMax: 10000 })}
          {field('deadline_us', { sliderMax: 100000 })}
        </div>
      </fieldset>

      <fieldset>
        <SectionLabel>Resources</SectionLabel>
        <div className="rounded-tile border border-line p-4">
          <Toggle
            label="Private pulse pool"
            checked={poolEnabled}
            disabled={disabled}
            onChange={(on) => onChange(on ? { pool_size: config.pool_size || 512 } : { pool_size: 0, pool_rearm: 0 })}
            description="ChannelCreatePulsePool with an explicit exhaustion notification; the default SIGKILL policy is never used."
          />
          <AnimatePresence initial={false}>
            {poolEnabled && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="grid gap-x-8 gap-y-5 pt-5 md:grid-cols-2">
                  {field('pool_size', { sliderMax: 100000 })}
                  {field('pool_rearm', { sliderMax: Math.max(1, config.pool_size + 1) })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </fieldset>

      <div className="rounded-tile border border-dashed border-plum/20 bg-plum/[0.02]">
        <button
          type="button"
          onClick={() => setAdvanced((v) => !v)}
          aria-expanded={advanced}
          aria-controls="advanced-settings"
          className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left"
        >
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-[13px] font-medium text-plum">
              <Settings2 className="size-4 text-muted" aria-hidden /> Advanced engine settings
            </span>
            {!advanced && (
              <span className="mt-1 block font-mono text-[11.5px] leading-relaxed text-muted">
                {config.pacing} pacing · {config.fixed_priority ? 'fixed' : 'inherited'} priority · sender P{config.sender_thread_priority} · receiver P{config.receiver_thread_priority} · interval {config.interval_ms} ms · {config.sample_limit} samples
              </span>
            )}
          </span>
          <ChevronDown className={cx('mt-0.5 size-4 shrink-0 text-muted transition-transform', advanced && 'rotate-180')} aria-hidden />
        </button>
        <AnimatePresence initial={false}>
          {advanced && (
            <motion.div id="advanced-settings" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="space-y-5 border-t border-dashed border-plum/15 px-4 pt-4 pb-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-medium text-plum">Sender pacing</span>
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
                <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
                  {field('sender_thread_priority')}
                  {field('receiver_thread_priority')}
                  {field('receive_timeout_ms')}
                  {field('interval_ms', { sliderMax: 2000 })}
                  {field('max_pulses')}
                  {field('max_outstanding', { sliderMax: 200000 })}
                  {field('eagain_abort', { sliderMax: 100000 })}
                  {field('sample_limit')}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
