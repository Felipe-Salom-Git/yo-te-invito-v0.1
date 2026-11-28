'use strict';

/**
 * V3.4-E3 — Build id for web and scanner (next.config.js), never incremented by hand.
 * Id de build para web y scanner.
 *
 * - `APP_BUILD_ID` env wins (CI / deploy can pin it; allowed chars: A-Z a-z 0-9 . _ -).
 * - Otherwise `<git short sha>-<build timestamp base36>`, so two builds of the same commit still differ.
 * - The resolved id is written back to `process.env.APP_BUILD_ID`, so every config evaluation and worker of
 *   the same `next build` agrees on it.
 */
const { execSync } = require('child_process');

const SAFE_BUILD_ID = /^[A-Za-z0-9._-]{1,64}$/;

function readGitShortSha() {
  try {
    const sha = execSync('git rev-parse --short=10 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return /^[0-9a-f]{4,40}$/.test(sha) ? sha : 'nogit';
  } catch {
    return 'nogit';
  }
}

function resolveAppBuildId() {
  const fromEnv = (process.env.APP_BUILD_ID || '').trim();
  if (SAFE_BUILD_ID.test(fromEnv)) return fromEnv;
  const id = `${readGitShortSha()}-${Date.now().toString(36)}`;
  process.env.APP_BUILD_ID = id;
  return id;
}

module.exports = { resolveAppBuildId, SAFE_BUILD_ID };
