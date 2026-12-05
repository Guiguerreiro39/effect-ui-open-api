/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_APP_VERSION?: string;
  readonly VITE_OTLP_ENABLED?: string;
  readonly VITE_SENTRY_DSN?: string;
  readonly VITE_SENTRY_TRACES_SAMPLE_RATE?: string;
  readonly VITE_SENTRY_REPLAY_SAMPLE_RATE?: string;
  readonly VITE_DD_APPLICATION_ID?: string;
  readonly VITE_DD_CLIENT_TOKEN?: string;
  readonly VITE_DD_SITE?: string;
  readonly VITE_DD_SERVICE?: string;
  readonly VITE_DD_SESSION_SAMPLE_RATE?: string;
  readonly VITE_DD_REPLAY_SAMPLE_RATE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
