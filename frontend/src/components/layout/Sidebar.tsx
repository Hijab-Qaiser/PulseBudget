import { useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Archive, ChartColumn, FlaskConical, LayoutDashboard, Moon, Sun, type LucideIcon } from 'lucide-react';
import { BrandMark } from '../ui/HeartbeatWave';
import { useSystemStatus } from '../../context/SystemStatus';
import { useLabSession } from '../../context/LabSession';
import { useQnxView } from '../../context/useQnxView';
import { AnimatedFigure } from '../motion/AnimatedNumber';
import { currentTheme, setTheme, type Theme } from '../../motion/theme';
import { cx } from '../../lib/cx';

const NAV_ITEMS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/', label: 'Command Centre', icon: LayoutDashboard },
  { to: '/lab', label: 'Experiment Lab', icon: FlaskConical },
  { to: '/analytics', label: 'Analytics', icon: ChartColumn },
  { to: '/vault', label: 'Vault', icon: Archive },
];

interface Plate { y: number; h: number }

/**
 * The slim sidebar, on the ground colour. One plate marks the current page
 * and glides to the page picked; a second follows the pointer and lingers a
 * moment when it leaves. On phones the same links form a bottom bar.
 */
export function Sidebar() {
  const { health, qnx, checkQnx, qnxChecking } = useSystemStatus();
  const { stream, runId } = useLabSession();
  const view = useQnxView();
  const { pathname } = useLocation();
  const list = useRef<HTMLUListElement>(null);
  const [sel, setSel] = useState<Plate | null>(null);
  const [hover, setHover] = useState<Plate | null>(null);
  const [hovering, setHovering] = useState(false);
  const [theme, setThemeState] = useState<Theme>(() => (typeof document === 'undefined' ? 'light' : currentTheme()));
  const running = stream.status === 'running' || stream.status === 'queued';
  const elapsed = stream.latestProgress?.elapsed_ms ?? null;

  useLayoutEffect(() => {
    const measure = () => {
      const a = list.current?.querySelector<HTMLElement>('a[aria-current="page"]');
      setSel(a ? { y: a.offsetTop, h: a.offsetHeight } : null);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [pathname]);

  const plate = 'pointer-events-none absolute inset-x-0 top-0 hidden rounded-ctl sm:block';

  return (
    <aside
      aria-label="Main navigation"
      className={cx(
        'fixed inset-x-2 bottom-2 z-40 flex items-center rounded-sheet border border-line bg-sheet p-1',
        'sm:static sm:z-auto sm:w-14 sm:shrink-0 sm:flex-col sm:items-stretch sm:rounded-none sm:border-0 sm:bg-transparent sm:px-2 sm:py-3',
        'lg:w-[212px] lg:px-3',
      )}
    >
      <div className="hidden items-center gap-2.5 px-1.5 pt-1 pb-6 sm:flex">
        <BrandMark className="size-7 shrink-0" />
        <p className="hidden text-[15px] font-semibold tracking-[-0.015em] text-strong lg:block">PulseBudget</p>
      </div>

      <nav className="min-w-0 flex-1">
        <ul ref={list} className="relative flex items-center justify-around sm:block" onMouseLeave={() => setHovering(false)}>
          <li role="presentation" aria-hidden
            className={cx(plate, 'bg-hover', hovering ? 'opacity-100' : 'opacity-0')}
            style={{
              transform: hover ? `translateY(${hover.y}px)` : undefined,
              height: hover?.h,
              transition: hovering
                ? 'transform 200ms cubic-bezier(.22,1,.36,1), opacity 120ms cubic-bezier(0,0,.2,1)'
                : 'opacity 180ms cubic-bezier(0,0,.2,1) 120ms',
            }} />
          <li role="presentation" aria-hidden
            className={cx(plate, 'bg-sel transition-transform duration-[260ms] ease-[cubic-bezier(.22,1,.36,1)]', !sel && 'opacity-0')}
            style={sel ? { transform: `translateY(${sel.y}px)`, height: sel.h } : undefined} />
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <li key={to} className="relative flex-1 sm:flex-none">
              <NavLink
                to={to}
                end={to === '/'}
                title={label}
                onMouseEnter={(e) => { setHover({ y: e.currentTarget.offsetTop, h: e.currentTarget.offsetHeight }); setHovering(true); }}
                className={({ isActive }) => cx(
                  'flex h-10 items-center justify-center gap-2.5 rounded-ctl text-[14px] transition-colors sm:h-[34px] lg:justify-start lg:px-2.5',
                  isActive ? 'font-medium text-strong' : 'text-muted hover:text-ink',
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="hidden min-w-0 flex-1 truncate lg:block">{label}</span>
                <span className="sr-only lg:hidden">{label}</span>
                {to === '/lab' && running && (
                  <span className="hidden text-[13px] text-muted lg:inline" title="Experiment in progress">
                    {elapsed !== null && runId ? <AnimatedFigure value={elapsed} kind="ms" /> : 'running'}
                  </span>
                )}
                {to === '/lab' && running && <span className="sr-only"> (experiment running)</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="hidden sm:block">
        <button
          type="button"
          onClick={() => void checkQnx()}
          disabled={qnxChecking || !health}
          title="Re-check the QNX connection"
          className="block w-full rounded-ctl px-2.5 py-2 text-left transition-colors hover:bg-hover disabled:cursor-default disabled:hover:bg-transparent"
        >
          <span className={cx('hidden text-[13.5px] font-medium lg:block', view.cls)}>{view.label}</span>
          <span className="mt-0.5 hidden truncate text-[13px] text-quiet lg:block">
            {qnx?.configured && qnx.host
              ? <>{qnx.username ?? '?'}@{qnx.host}{qnx.round_trip_ms != null && <> · {Math.round(qnx.round_trip_ms)} ms</>}</>
              : 'Re-check connection'}
          </span>
          <span className={cx('block text-center text-[13px] font-semibold lg:hidden', view.cls)} aria-hidden>QNX</span>
          <span className="sr-only lg:hidden">{view.label}. Re-check connection</span>
        </button>
        <div className="mt-1 flex items-center justify-center gap-2 border-t border-line px-1 pt-2 lg:justify-between lg:pl-2.5">
          <span className="hidden truncate text-[13px] text-quiet lg:block">
            v{__APP_VERSION__}
          </span>
          <button
            type="button"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            onClick={(e) => {
              const next: Theme = theme === 'dark' ? 'light' : 'dark';
              setTheme(next, e.currentTarget);
              setThemeState(next);
            }}
            className="grid size-7 shrink-0 place-items-center rounded-ctl text-muted transition-colors hover:bg-hover hover:text-strong"
          >
            {theme === 'dark' ? <Sun className="size-4" strokeWidth={1.75} aria-hidden /> : <Moon className="size-4" strokeWidth={1.75} aria-hidden />}
          </button>
        </div>
      </div>
    </aside>
  );
}
