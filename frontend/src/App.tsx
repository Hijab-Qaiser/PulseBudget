import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, type Location } from 'react-router-dom';
import { SystemStatusProvider } from './context/SystemStatus';
import { AppShell } from './components/layout/AppShell';

// Pages are code-split so the shell renders before the chart libraries load.
const CommandCentre = lazy(() => import('./pages/CommandCentre').then((m) => ({ default: m.CommandCentre })));
const ExperimentLab = lazy(() => import('./pages/ExperimentLab').then((m) => ({ default: m.ExperimentLab })));
const Analytics = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.Analytics })));
const Vault = lazy(() => import('./pages/Vault').then((m) => ({ default: m.Vault })));

const renderRoutes = (location: Location) => (
  <Routes location={location}>
    <Route index element={<CommandCentre />} />
    <Route path="lab" element={<ExperimentLab />} />
    <Route path="analytics" element={<Analytics />} />
    <Route path="vault" element={<Vault />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);

export function AppRoutes() {
  return <AppShell renderRoutes={renderRoutes} />;
}

export function App() {
  return (
    <SystemStatusProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </SystemStatusProvider>
  );
}
