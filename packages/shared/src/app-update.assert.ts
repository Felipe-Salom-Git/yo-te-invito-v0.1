/**
 * V3.4-E3 — New-version detection: simulated deploys (build A → B → C), rate limits, dismissals,
 * reload outcomes (applied / stale cache / newer deploy) and multi-tab state. No automatic reloads.
 * Detección de nueva versión: despliegues simulados, límites, descartes, resultado de recarga y pestañas.
 * Run: pnpm --filter api run test:app-update
 */
import {
  APP_UPDATE_MIN_RECHECK_MS,
  APP_VERSION_PATH,
  appUpdateStorageKeys,
  buildAppVersionUrl,
  createAppUpdateWatcher,
  isNewBuildAvailable,
  parseAppVersionResponse,
  parsePendingAppUpdate,
  resolveAppUpdatePrompt,
  resolveAppUpdateReloadOutcome,
  serializePendingAppUpdate,
} from './app-update';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

const A = 'abc1234567-mx00aaaa';
const B = 'abc1234567-mx00bbbb';
const C = 'def7654321-mx00cccc';

/** Simulated tab: its own build id, the deployed id behind `/api/app-version`, a clock and visibility. */
function createTab(currentBuildId: string, server: { buildId: string; failing?: boolean }) {
  let clock = 1_000_000;
  let visible = true;
  let online = true;
  let requests = 0;
  const seen: string[] = [];
  const watcher = createAppUpdateWatcher({
    currentBuildId,
    now: () => clock,
    isVisible: () => visible,
    isOnline: () => online,
    fetchServerBuildId: async () => {
      requests += 1;
      if (server.failing) throw new Error('network');
      return parseAppVersionResponse({ buildId: server.buildId });
    },
    onNewBuild: (id) => seen.push(id),
  });
  return {
    watcher,
    seen: () => [...seen],
    advance: (ms: number) => {
      clock += ms;
    },
    setVisible: (v: boolean) => {
      visible = v;
    },
    setOnline: (v: boolean) => {
      online = v;
    },
    requests: () => requests,
  };
}

async function main() {
  // ---------- Pure helpers ----------
  assert(!isNewBuildAvailable(A, A), 'same build → no update');
  assert(isNewBuildAvailable(A, B), 'different build → update');
  assert(!isNewBuildAvailable('', B) && !isNewBuildAvailable(A, ''), 'unknown ids never prompt');
  assert(buildAppVersionUrl(1_700_000_000_000).startsWith(`${APP_VERSION_PATH}?t=`), 'cache-busting version URL');
  assert(parseAppVersionResponse({ buildId: B }) === B, 'valid response parsed');
  assert(parseAppVersionResponse({ buildId: '' }) === null, 'empty id rejected');
  assert(parseAppVersionResponse('<html>proxy error</html>') === null, 'HTML error page rejected');
  const webKeys = appUpdateStorageKeys('yti');
  const scannerKeys = appUpdateStorageKeys('yts');
  assert(webKeys.dismissed !== scannerKeys.dismissed, 'web and scanner keep separate storage keys');

  // ---------- Deploy simulation: tab on A, server goes A → B ----------
  const server = { buildId: A };
  const tab = createTab(A, server);
  await tab.watcher.check();
  assert(tab.seen().length === 0 && tab.requests() === 1, 'build A deployed: no banner');

  server.buildId = B;
  tab.advance(10_000);
  await tab.watcher.check();
  assert(tab.requests() === 1, `rechecks are rate-limited (${APP_UPDATE_MIN_RECHECK_MS / 1000} s)`);

  tab.advance(APP_UPDATE_MIN_RECHECK_MS);
  tab.setVisible(false);
  await tab.watcher.check();
  assert(tab.requests() === 1, 'hidden tab does not poll');
  tab.setVisible(true);
  tab.setOnline(false);
  await tab.watcher.check();
  assert(tab.requests() === 1, 'offline tab does not poll');
  tab.setOnline(true);

  await Promise.all([tab.watcher.check(), tab.watcher.check()]);
  assert(tab.requests() === 2, 'concurrent triggers share one request');
  assert(tab.seen().length === 1 && tab.seen()[0] === B, 'build B detected');

  let prompt = resolveAppUpdatePrompt({ currentBuildId: A, serverBuildId: B });
  assert(prompt.kind === 'available' && prompt.buildId === B, 'banner "Hay una nueva versión" offered');

  // "Más tarde": same build never prompts again (any tab, via localStorage); a newer one does.
  prompt = resolveAppUpdatePrompt({ currentBuildId: A, serverBuildId: B, dismissedBuildId: B });
  assert(prompt.kind === 'hidden', 'dismissed build stays hidden (no repeated prompts)');
  prompt = resolveAppUpdatePrompt({ currentBuildId: A, serverBuildId: C, dismissedBuildId: B });
  assert(prompt.kind === 'available' && prompt.buildId === C, 'a newer deploy prompts again');

  // ---------- Errors ----------
  {
    const flaky = { buildId: B, failing: true };
    const t = createTab(A, flaky);
    await t.watcher.check();
    assert(t.seen().length === 0, 'network error: no banner, no throw');
    flaky.failing = false;
    t.advance(APP_UPDATE_MIN_RECHECK_MS);
    await t.watcher.check();
    assert(t.seen()[0] === B, 'next trigger after an error still detects the update');
    t.watcher.stop();
    t.advance(APP_UPDATE_MIN_RECHECK_MS);
    await t.watcher.check();
    assert(t.requests() === 2, 'stopped watcher (unmounted) makes no requests');
  }

  // ---------- Reload outcomes (no loops) ----------
  const pending = { from: A, target: B };
  const raw = serializePendingAppUpdate(pending);
  assert(JSON.stringify(parsePendingAppUpdate(raw)) === JSON.stringify(pending), 'pending update round-trips');
  assert(parsePendingAppUpdate('not json') === null && parsePendingAppUpdate(null) === null, 'corrupt pending ignored');
  assert(resolveAppUpdateReloadOutcome(B, pending) === 'applied', 'reload lands on B → applied');
  assert(resolveAppUpdateReloadOutcome(C, pending) === 'applied', 'reload lands on an even newer C → applied');
  assert(resolveAppUpdateReloadOutcome(A, pending) === 'failed', 'reload still on A (stale HTML) → failed');
  assert(resolveAppUpdateReloadOutcome(A, null) === 'none', 'normal page load → none');

  prompt = resolveAppUpdatePrompt({ currentBuildId: A, serverBuildId: B, failedBuildId: B });
  assert(prompt.kind === 'failed', 'failed reload shows a hint instead of reloading again');
  prompt = resolveAppUpdatePrompt({ currentBuildId: A, serverBuildId: B, failedBuildId: B, dismissedBuildId: B });
  assert(prompt.kind === 'failed', 'hint wins over a stale dismissal until closed');
  prompt = resolveAppUpdatePrompt({ currentBuildId: B, serverBuildId: B, failedBuildId: B });
  assert(prompt.kind === 'hidden', 'once on B nothing is shown');

  // ---------- Two tabs ----------
  {
    const shared = { buildId: B };
    const tab1 = createTab(A, shared);
    const tab2 = createTab(A, shared);
    await tab1.watcher.check();
    await tab2.watcher.check();
    assert(tab1.seen()[0] === B && tab2.seen()[0] === B, 'both old tabs detect B independently');
    const tab3 = createTab(B, shared);
    await tab3.watcher.check();
    assert(tab3.seen().length === 0, 'tab already reloaded on B shows nothing');
  }

  console.log('\nAll app update assertions passed.');
}

main().catch((e) => {
  console.error(e);
  throw e;
});
