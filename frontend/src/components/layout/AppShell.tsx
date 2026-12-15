import { Suspense, useEffect, useRef, type ReactNode } from 'react';
import { useLocation, type Location } from 'react-router-dom';
import { Skeleton } from '../ui/States';
import { Sidebar } from './Sidebar';
import { useSystemStatus } from '../../context/SystemStatus';
import { Button } from '../ui/Button';
import { ToastProvider, useToast } from '../../context/Toast';
import { LabSessionProvider } from '../../context/LabSession';

/** `renderRoutes` receives the location to render. */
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

/**
 * Two surfaces, the same on every page: a slim sidebar on the ground colour
 * and one rounded sheet for the page. The shell (sidebar, session, event
 * stream) stays mounted; only the page inside the sheet changes.
 */
function Shell({ renderRoutes }: { renderRoutes: (location: Location) => ReactNode }) {
  const { health, healthError, healthLoading, refreshHealth } = useSystemStatus();
  const location = useLocation();
  const sheet = useRef<HTMLDivElement>(null);
  useReconnectNotice();

  useEffect(() => { sheet.current?.scrollTo?.({ top: 0 }); }, [location.pathname]);

  return (
    <div className="app-shell flex h-dvh bg-ground">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:rounded-ctl focus:bg-card focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>
      <Sidebar />
      <main id="main" className="m-2 mb-[4.25rem] flex min-w-0 flex-1 flex-col overflow-hidden rounded-sheet border border-line bg-sheet sm:mb-2 sm:ml-0">
        {!healthLoading && !health && healthError && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-line bg-bad-bg px-5 py-2.5 text-[13.5px]">
            <span className="flex-1 text-ink">
              <strong className="font-semibold text-bad">Backend unreachable.</strong>{' '}
              {healthError.hint ?? healthError.message} Nothing on this page is live until it responds.
            </span>
            <Button size="sm" variant="secondary" onClick={() => void refreshHealth()}>Retry</Button>
          </div>
        )}
        {(health?.environment_note || health?.startup_status) && (
          <p role="status" className="border-b border-line px-5 py-2 text-[13px] text-muted">
            {health.startup_status && <span className="mr-3 font-medium text-ink">{health.startup_status}</span>}
            {health.environment_note}
          </p>
        )}
        <div ref={sheet} className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<PageFallback />}>
            <div key={location.pathname} className="h-full">{renderRoutes(location)}</div>
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function PageFallback() {
  return (
    <div className="flex h-full flex-col gap-3 p-4 sm:p-5" role="status" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-20 rounded-panel" />
      <Skeleton className="min-h-40 flex-1 rounded-panel" />
    </div>
  );
}
