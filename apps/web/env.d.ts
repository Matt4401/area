/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the AREA HTTP API. Unused until the API client lands (#38). */
  readonly VITE_API_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
