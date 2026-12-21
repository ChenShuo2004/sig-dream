import { flushCompileCache } from 'node:module';
import type { ProjectStore } from './projects/store.ts';
import type { ProjectWatcher } from './projects/watcher.ts';
import { cleanAbandonedExports } from './workflows/http-jobs.ts';

export function startupMaintenance(store: ProjectStore, watcher: ProjectWatcher | undefined,
  tempRoot: string | undefined, recover: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  let recovery: Promise<void> | undefined;
  const recoverOnce = () => recovery ??= recover().catch(() => console.warn('Agent configuration recovery pending'));
  async function watch() {
    await store.ensureRoot();
    if (!watcher) return;
    watcher.watchProjectsRoot(store);
    await watcher.syncProjects(store).catch(() => undefined);
  }
  return {
    recoverOnce,
    start() {
      return pending ??= Promise.allSettled([watch(), cleanAbandonedExports(tempRoot), recoverOnce()]).then(results => {
        const failed = results.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
      });
    },
    async drain() {
      await pending?.catch(() => {});
    },
  };
}

export function announceDesktopReady(url: string, shutdown: () => void) {
  if (!process.send) return;
  if (!process.connected) return shutdown();
  process.send({ type: 'opentv:ready', url }, error => { if (error) shutdown(); });
  setImmediate(() => flushCompileCache());
}
