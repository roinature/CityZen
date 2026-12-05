/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PASCAL_URL?: string;
  readonly VITE_ICE_SERVERS?: string;
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
  /** Public web build that desktop invite links point to. */
  readonly VITE_PUBLIC_WEB_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** True in the build packed into the desktop app. */
declare const __DESKTOP_BUILD__: boolean;
