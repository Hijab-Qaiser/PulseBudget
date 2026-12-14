# PulseBudget frontend

The web UI for PulseBudget has four screens:

* **Command Centre** (`/`): system status checked by the backend, KPIs from completed runs only (partial runs are excluded and counted), a latency trend that marks partial runs, the pulse-outcome breakdown, recent experiments and quick actions.
* **Experiment Lab** (`/lab`, `/lab?run=<id>`): configuration on the left and a sticky run panel on the right, which holds the only Start button, Cancel, Reset and live monitoring over Server-Sent Events. Below them are the result (partial results are labelled), the Smart Advisor, report exports and the technical log. Other screens can open the Lab pre-filled for a re-run or an advisor suggestion. The Lab never starts a run by itself.
* **Intelligence & Analytics** (`/analytics?id=<id>[&compare=<id,…>]`):
  * an experiment selector;
  * seven KPIs, with deltas only against a reference run you choose, as computed by `POST /api/compare`, and hidden when the backend says the runs are not directly comparable;
  * the engine's latency histogram with percentile markers;
  * percentile analysis, pulse delivery and deadline analysis;
  * per-interval latency exactly as recorded;
  * the Smart Advisor;
  * a comparison workspace (up to 10 candidates from the same data source);
  * technical details, including the backend's QEMU/hypervisor limitation.
* **Experiment Vault** (`/vault`):
  * search, plus status, pattern, source and date filters with removable chips, and sorting;
  * table and card views;
  * a details drawer with a replay of the recorded per-interval timeline, labelled "Recorded timeline · not a new run";
  * re-run through the Lab, reports, and delete with confirmation;
  * multi-select comparison.

Stack: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Framer Motion, Lucide and React Router. Fonts (Plus Jakarta Sans, Inter, JetBrains Mono) are bundled locally through Fontsource. No CDN is used.

## Run it

Start the backend first (see the root README). It listens on `http://127.0.0.1:8000`.

Requires Node.js 22.12 or newer (tested with v26.13.0 and npm 12.2.3; see `.nvmrc`). `npm ci` installs the exact
versions in `package-lock.json`:

```powershell
cd frontend
npm ci
npm run dev        # http://127.0.0.1:5173
```

The dev server and `npm run preview` (port 4173) forward `/api` to the backend, so the browser talks only to one origin and no CORS setup is needed.

| Variable | Default | Purpose |
|---|---|---|
| `VITE_BACKEND_URL` | `http://127.0.0.1:8000` | Backend the dev/preview proxy forwards `/api` to |
| `VITE_API_BASE_URL` | empty (same origin) | Absolute API origin for a build served without the proxy. The backend must list the page origin in `PB_CORS_ORIGINS` |

Copy `.env.example` to `.env.local` to override them. No secrets belong in frontend env files. Anything prefixed `VITE_` is compiled into the bundle.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with the API proxy |
| `npm run build` | Type-check (`tsc -b`), then a production build into `dist/` |
| `npm run preview` | Serve `dist/` with the same proxy |
| `npm run typecheck` | TypeScript only |
| `npm run lint` | ESLint (flat config, React Hooks and React Refresh rules) |
| `npm test` | Vitest + Testing Library (jsdom) |

## How data is handled

* **Only the backend's documented API is used** (`/api/health`, `/api/qnx/*`, `/api/tests*` including `/replay` and `DELETE`, `/api/compare`, `/api/scenarios`, `/api/reports/*`). Types in `src/api/types.ts` mirror the backend's Pydantic models.
* **Real and synthetic data are always labelled.** Every result shows a `Real QNX` or `Synthetic preview · not QNX data` badge, taken from the backend's `data_source` field. The Command Centre defaults to real QNX runs and computes KPIs only from the selected scope.
* **There is no automatic fallback to synthetic data.** If QNX is unreachable, starting a real experiment is blocked and the reason is shown. Synthetic preview can be selected only when the backend has it enabled (`PB_ENABLE_SYNTHETIC_PREVIEW=true`).
* **Nothing is simulated in the browser.** Live progress comes only from the backend's SSE `progress` events. Latency appears when the engine's result arrives, because the API does not stream latency. The stress-pattern preview is a calculation from the configuration and is labelled "configuration preview · not measured".
* **The Smart Advisor is deterministic and rule-based.** It is labelled as such, not as generative AI.
* **Partial results are never treated as complete measurements.** Cancelled or failed runs that returned data carry a "Partial result" badge everywhere. They are excluded from Command Centre KPIs, and the backend marks them as not directly comparable.
* **Replay is not a re-run.** Replay plays back stored interval frames at a fixed pace and is labelled as a recording. Re-run opens the Lab pre-filled; starting it creates a new experiment.
* **Animation never invents data.** Counters animate towards the exact measured value, with the exact value always available to screen readers. Charts animate only between real data states, and nothing is interpolated between interval rows.
* SSE reconnects with exponential backoff and de-duplicates events by sequence number. After repeated failures it reports "connection lost" rather than guessing at the state.

## Layout and accessibility

* Responsive layout: a bottom tab bar on phones (checked at 390 px), an icon rail on tablets and the full sidebar on desktops.
* Keyboard-operable segmented controls, toggles, sliders with paired numeric inputs, a focus-trapped confirm dialog, a skip link and visible focus rings.
* Motion uses shared tokens (`src/lib/motion.ts`): page transitions of 220 ms, card stagger of 50 ms, counters, chart draw-in and a live heartbeat while a run is active. Everything uses transform and opacity, and `prefers-reduced-motion` turns it off (counters then show the final value immediately).
* The drawer and dialogs trap focus, close on Escape and return focus to the element that opened them.
* Chart colours come from a palette checked for colour-vision-deficiency separation. Chart values always have text labels or a table view, so colour is never the only cue.

## Project layout

```
src/
  api/          client, types, SSE hook (useExperimentStream)
  context/      system status (health polling, QNX check), toasts
  components/   ui/ layout/ charts/ command/ lab/ analytics/ vault/ motion/
  lib/          formatting, config validation, pattern preview, outcomes, histogram, compare, motion tokens, logs
  pages/        CommandCentre, ExperimentLab, Analytics, Vault (lazy-loaded)
  test/         setup and test helpers (fake fetch and EventSource)
```
