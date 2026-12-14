/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute API origin for builds served without the Vite proxy. Empty = same origin. */
  readonly VITE_API_BASE_URL?: string;
  /** Backend the dev/preview proxy forwards /api to (read by vite.config.ts). */
  readonly VITE_BACKEND_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __APP_VERSION__: string;
