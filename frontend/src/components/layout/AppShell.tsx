import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, type Location } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ServerOff } from 'lucide-react';
import { routeIndex, stageVariants, type StageMode } from '../../lib/motion';
import { Skeleton } from '../ui/States';
import { Sidebar } from './Sidebar';
import { Backdrop } from './Backdrop';
import { useSystemStatus } from '../../context/SystemStatus';
import { Button } from '../ui/Button';
import { ToastProvider, useToast } from '../../context/Toast';
import { LabSessionProvider } from '../../context/LabSession';

/** `renderRoutes` receives the location to render, frozen for the outgoing screen. */
export function AppShell({ renderRoutes }: { renderRoutes: (location: Location) => ReactNode }) {
  return (
    <ToastProvider>
      <LabSessionProvider>
        <Shell renderRoutes={renderRoutes} />
      </LabSessionProvider>
    </ToastProvider>
  );
}

/** Announces when the backend comes back after being unreachable. */
function useReconnectNotice() {
  const { health, healthError } = useSystemStatus();
  const toast = useToast();
  const wasDown = useRef(false);
  useEffect(() => {
    if (!health && healthError) wasDown.current = true;
    else if (health && wasDown.current) {
      wasDown.current = false;
      toast({ tone: 'success', title: 'Backend connection restored', body: 'Live status and data are updating again.' });
    }
  }, [health, healthError, toast]);
}

function useStageMode(): StageMode {
  const reduce = useReducedMotion();
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 767px)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 767px)');
    if (!mq) return undefined;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduce ? 'fade' : narrow ? 'slide' : 'flip';
}

function Shell({ renderRoutes }: { renderRoutes: (location: Location) => ReactNode }) {
  const { health, healthError, healthLoading, refreshHealth } = useSystemStatus();
  const location = useLocation();
  const mode = useStageMode();
  useReconnectNotice();

  // Direction-aware: moving down the navigation turns the stage one way, up the other.
  const [nav, setNav] = useState({ path: location.pathname, dir: 1 });
  if (nav.path !== location.pathname) {
    setNav({ path: location.pathname, dir: routeIndex(location.pathname) >= routeIndex(nav.path) ? 1 : -1 });
  }
  useEffect(() => { window.scrollTo?.({ top: 0 }); }, [location.pathname]);

  return (
    <div className="relative min-h-screen">
      <Backdrop pathname={location.pathname} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:rounded-xl focus:bg-card focus:px-3 focus:py-2 focus:shadow-card">
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1720px] gap-3 p-3 sm:gap-5 sm:p-4 lg:gap-8 lg:p-6">
        <Sidebar />
        <main id="main" className="min-w-0 flex-1 pb-28 sm:pb-12 lg:pt-2">
          {!healthLoading && !health && healthError && (
            <div role="alert" className="glass-solid mb-6 flex flex-wrap items-center gap-3 !rounded-2xl px-4 py-3 text-sm">
              <ServerOff className="size-4 text-rose-700" aria-hidden />
              <span className="flex-1 text-plum">
                <strong className="font-semibold text-rose-700">Backend unreachable.</strong>{' '}
                {healthError.hint ?? healthError.message} Nothing on this page is live until it responds.
              </span>
              <Button size="sm" variant="secondary" onClick={() => void refreshHealth()}>Retry</Button>
            </div>
          )}
          {/* The shell (sidebar, session, SSE) stays mounted; only screens turn. */}
          <div className="pb-stage">
            <AnimatePresence initial={false} custom={{ dir: nav.dir, mode }}>
              <motion.div
                key={location.pathname}
                custom={{ dir: nav.dir, mode }}
                variants={stageVariants}
                initial="enter"
                animate="center"
                exit="exit"
                style={{ transformOrigin: nav.dir > 0 ? '0% 30%' : '100% 30%' }}
              >
                <Suspense fallback={<PageFallback />}>{renderRoutes(location)}</Suspense>
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}

function PageFallback() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading page">
      <Skeleton className="h-14 w-80" />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        <Skeleton className="h-56 rounded-[1.75rem] md:col-span-7" />
        <Skeleton className="h-56 rounded-[1.75rem] md:col-span-5" />
      </div>
      <Skeleton className="h-72 rounded-[1.75rem]" />
    </div>
  );
}
