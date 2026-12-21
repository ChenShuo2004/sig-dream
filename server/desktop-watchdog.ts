import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import type { DiagnosticsRecorder } from './diagnostics.ts';

export function parentGone(raw: string | undefined, probe = process.kill): boolean {
  const pid = Number(raw);
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    probe(pid, 0);
    return false;
  } catch (error) {
    // EPERM still means the parent exists.
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

// Install before awaiting startup. The parent can disappear before listen().
export function watchDesktopParent(close: () => Promise<void>, refresh?: () => void) {
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    // With no supervisor left, a stuck connection cannot keep the orphan alive.
    setTimeout(() => process.exit(1), 5_000).unref();
    void close().then(() => process.exit(0), () => process.exit(1));
  };
  if (process.connected) {
    process.on('message', message => {
      if (closing) return;
      if (message === 'opentv:shutdown') shutdown();
      if (message === 'opentv:refresh-projects') refresh?.();
      if (message === 'opentv:rss' && process.connected) {
        process.send?.({ type: 'opentv:rss', rss: process.memoryUsage.rss() }, error => { if (error) shutdown(); });
      }
    });
    process.once('disconnect', shutdown);
  }
  const pid = process.env.OPENTV_PARENT_PID;
  if (pid) {
    const check = () => { if (parentGone(pid)) shutdown(); };
    setInterval(check, 10_000).unref();
    check();
  }
  return shutdown;
}

export function monitorDesktopStalls(
  recorder: DiagnosticsRecorder,
  histogram: Pick<IntervalHistogram, 'enable' | 'disable' | 'reset' | 'max'> = monitorEventLoopDelay({ resolution: 100 }),
) {
  histogram.enable();
  const timer = setInterval(() => {
    const durationMs = Math.round(histogram.max / 1e6);
    histogram.reset();
    if (durationMs <= 2_000) return;
    console.warn('[opentv-sidecar] event loop blocked (ms)', durationMs);
    recorder.record({ scope: 'server_error', code: 'event_loop_stall', durationMs, errorCategory: 'timeout' });
  }, 30_000);
  timer.unref();
  return () => {
    clearInterval(timer);
    histogram.disable();
  };
}
