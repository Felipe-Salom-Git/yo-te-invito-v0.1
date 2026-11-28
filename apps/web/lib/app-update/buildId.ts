/** Build id inlined at build time (next.config.js `env`). Empty in tooling that skips next.config. */
export const CURRENT_APP_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID ?? '';
