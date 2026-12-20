/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    title?: string;
    public?: boolean;
  }
}

declare module 'vue' {
  interface ComponentCustomProperties {
    /** Translate a UI string (see src/i18n.ts). */
    t: typeof import('./src/i18n').t;
  }
}
