/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_APP_NAME?: string;
  /**
   * OAuth client ID for the Google sign-in button.
   *
   * Public by design -- it ships in the bundle either way -- and the API verifies every
   * token against the same ID, so a forged one from another client is rejected there.
   * Absent turns the button off and leaves password sign-in working.
   */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
