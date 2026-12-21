import type { ChildProcess } from 'node:child_process';

// Only the spawned child can establish readiness. A separate HTTP server may
// have won the port between the bind probe and the child's listen().
export function waitForSidecar(child: ChildProcess, origin: string, timeoutMs = 45_000, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      clearTimeout(slow);
      signal?.removeEventListener('abort', aborted);
      child.off('message', message);
      child.off('error', finish);
      child.off('exit', exited);
      child.off('disconnect', exited);
      if (error) reject(error);
      else resolve();
    };
    const message = (value: unknown) => {
      if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'opentv:ready') return;
      finish('url' in value && value.url === origin ? undefined : new Error('Unexpected backend origin'));
    };
    const aborted = () => finish(new Error('Sidecar startup cancelled'));
    const slow = setTimeout(() => console.warn('[opentv-sidecar] still waiting for startup after 10s'), 10_000);
    const exited = () => finish(new Error('sig-dream backend exited before becoming ready.'));
    const timer = setTimeout(() => finish(new Error('sig-dream backend readiness timed out.')), timeoutMs);
    child.on('message', message);
    child.once('error', finish);
    child.once('exit', exited);
    child.once('disconnect', exited);
    if (signal?.aborted) aborted();
    else signal?.addEventListener('abort', aborted, { once: true });
  });
}

export function readSidecarRss(child: ChildProcess | null): Promise<number | undefined> {
  if (!child?.connected) return Promise.resolve(undefined);
  return new Promise(resolve => {
    const finish = (rss?: number) => {
      clearTimeout(timer);
      child.off('message', message);
      resolve(rss);
    };
    const message = (value: unknown) => {
      if (value && typeof value === 'object' && 'type' in value && value.type === 'opentv:rss' &&
          'rss' in value && typeof value.rss === 'number' && Number.isSafeInteger(value.rss) && value.rss > 0) {
        finish(value.rss);
      }
    };
    const timer = setTimeout(finish, 1500);
    child.on('message', message);
    try {
      child.send('opentv:rss', error => { if (error) finish(); });
    } catch { finish(); }
  });
}
