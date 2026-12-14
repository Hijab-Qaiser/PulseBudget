import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BrandMark } from '../ui/HeartbeatWave';
import { useSystemStatus } from '../../context/SystemStatus';
import { useLabSession } from '../../context/LabSession';
import { QnxDot } from './QnxIndicator';
import { useQnxView } from '../../context/useQnxView';
import { SPRING } from '../../lib/motion';
import { cx } from '../../lib/cx';
import { NavGlyph, type GlyphName } from './NavGlyph';

const NAV_ITEMS: { to: string; label: string; short: string; glyph: GlyphName; index: string }[] = [
  { to: '/', label: 'Command Centre', short: 'Overview', glyph: 'overview', index: '01' },
  { to: '/lab', label: 'Experiment Lab', short: 'Lab', glyph: 'lab', index: '02' },
  { to: '/analytics', label: 'Intelligence & Analytics', short: 'Analytics', glyph: 'analytics', index: '03' },
  { to: '/vault', label: 'Experiment Vault', short: 'Vault', glyph: 'vault', index: '04' },
];

export function Sidebar() {
  const { health, qnx, checkQnx, qnxChecking } = useSystemStatus();
  const { stream } = useLabSession();
  const view = useQnxView();
  const running = stream.status === 'running' || stream.status === 'queued';
  return (
    <aside
      aria-label="Main navigation"
      className={cx(
        // Phones: floating glass tab bar. Tablet: icon rail. Desktop: full floating rail.
        'glass fixed inset-x-3 bottom-3 z-40 flex items-center gap-1 !rounded-[1.4rem] p-1.5',
        'sm:sticky sm:inset-x-auto sm:top-4 sm:bottom-auto sm:z-30 sm:h-[calc(100vh-2rem)] sm:w-[76px] sm:shrink-0 sm:flex-col sm:items-stretch sm:gap-0 sm:!rounded-[1.9rem] sm:p-3',
        'lg:top-6 lg:h-[calc(100vh-3rem)] lg:w-[264px] lg:p-4',
      )}
    >
      <div className="hidden items-center gap-3 px-1 pt-1 pb-9 sm:flex">
        <BrandMark className="size-11 shrink-0" />
        <div className="hidden min-w-0 lg:block">
          <p className="font-display text-[19px] leading-6 font-bold tracking-[-0.035em]">
            <span className="text-brand-gradient">Pulse</span>Budget
          </p>
          <p className="eyebrow mt-0.5 !text-[10.5px]">QNX · PULSE LAB</p>
        </div>
      </div>

      <nav className="min-w-0 flex-1">
        <ul className="flex items-center justify-around gap-1 sm:block sm:space-y-1.5">
          {NAV_ITEMS.map((item) => (
            <li key={item.to} className="flex-1 sm:flex-none">
              <NavLink
                to={item.to}
                end={item.to === '/'}
                title={item.label}
                className={({ isActive }) =>
                  cx(
                    'press group relative flex h-12 items-center justify-center gap-3 rounded-2xl px-2 text-[14.5px] transition-colors sm:justify-start lg:px-2.5',
                    isActive ? 'text-plum' : 'text-plum/62 hover:text-plum',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span layoutId="nav-liquid" className="absolute inset-0 rounded-2xl" transition={SPRING.snap} aria-hidden>
                        {/* liquid glass pill: white body, coloured light pooled at one end */}
                        <span className="absolute inset-0 rounded-2xl bg-white/85 shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(55_36_92/0.06),0_10px_24px_-14px_rgb(91_69_214/0.45)] ring-1 ring-white" />
                        <span className="absolute inset-y-1 left-1 w-16 rounded-xl bg-[radial-gradient(circle_at_30%_50%,rgb(243_79_124/0.22),transparent_70%)]" />
                      </motion.span>
                    )}
                    <NavGlyph name={item.glyph} active={isActive} className="relative" />
                    <span className="relative hidden min-w-0 flex-1 leading-tight lg:block">
                      <span className={cx('block', isActive ? 'font-semibold' : 'font-medium')}>{item.label}</span>
                    </span>
                    <span className="relative hidden font-mono text-[10.5px] text-subtle lg:inline">
                      {item.to === '/lab' && running ? <span className="inline-flex items-center gap-1 text-rose-700"><span className="size-1.5 animate-pulse rounded-full bg-rose" />LIVE</span> : item.index}
                    </span>
                    <span className="sr-only lg:hidden">{item.label}{item.to === '/lab' && running ? ' (experiment running)' : ''}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <button
        type="button"
        onClick={() => void checkQnx()}
        disabled={qnxChecking || !health}
        title="Re-check the QNX connection"
        className="press hidden shrink-0 rounded-2xl p-2.5 text-left ring-1 ring-white/80 transition-colors hover:bg-white/50 disabled:cursor-default sm:mt-4 sm:block lg:bg-white/40 lg:p-3.5"
      >
        <span className="flex items-center gap-2.5">
          <QnxDot className="mx-auto lg:mx-0" />
          <span className="hidden min-w-0 flex-1 lg:block">
            <span className="block text-[13px] font-semibold text-plum">{view.label}</span>
          </span>
        </span>
        <span className="mt-2 hidden font-mono text-[10.5px] leading-4 text-muted lg:block">
          {qnx?.configured && qnx.host ? <>{qnx.username ?? '?'}@{qnx.host}:{qnx.port}{qnx.round_trip_ms != null && <><br />SSH {Math.round(qnx.round_trip_ms)} ms · {qnx.engine_deployed ? `engine v${qnx.engine_version ?? '?'}` : 'engine not deployed'}</>}</> : 'Click to re-check'}
        </span>
        <span className="mt-2.5 hidden border-t border-plum/[0.07] pt-2 font-mono text-[10px] text-subtle lg:block">
          {health ? `API v${health.version}` : 'API unavailable'} · UI v{__APP_VERSION__}
        </span>
        <span className="sr-only">{view.label}. Re-check connection</span>
      </button>
    </aside>
  );
}
