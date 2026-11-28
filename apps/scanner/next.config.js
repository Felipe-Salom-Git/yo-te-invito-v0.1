const { resolveAppBuildId } = require('../../scripts/app-build-id.cjs');

const APP_BUILD_ID = resolveAppBuildId();

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@yo-te-invito/shared'],
  /** Same id for Next's router and the "Hay una actualización del scanner" check (`/api/app-version`). */
  generateBuildId: async () => APP_BUILD_ID,
  env: {
    NEXT_PUBLIC_APP_BUILD_ID: APP_BUILD_ID,
  },
};

module.exports = nextConfig;
