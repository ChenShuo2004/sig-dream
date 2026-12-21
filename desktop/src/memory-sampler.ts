import type { DesktopTracker } from './startup.ts';

type Metric = { type: string; memory: { workingSetSize: number } };

export function memorySnapshot(metrics: Metric[], sidecar?: number) {
  const bytes: Record<string, number> = { main_rss_bytes: process.memoryUsage.rss() };
  if (sidecar && Number.isSafeInteger(sidecar) && sidecar > 0) bytes.sidecar_rss_bytes = sidecar;
  for (const { type, memory } of metrics) {
    const key = type === 'Tab' ? 'renderer_rss_bytes' : type === 'GPU' ? 'gpu_rss_bytes'
      : type === 'Utility' ? 'utility_rss_bytes' : undefined;
    const rss = memory.workingSetSize * 1024;
    if (key && Number.isSafeInteger(rss) && rss > 0) bytes[key] = (bytes[key] ?? 0) + rss;
  }
  return bytes;
}

export function startMemorySampler(tracker: DesktopTracker, metrics: () => Metric[], sidecar: () => Promise<number | undefined>) {
  let stopped = false;
  let interval: ReturnType<typeof setInterval> | undefined;
  async function sample() {
    try {
      if (!tracker.isActive()) return;
      const rss = await sidecar();
      if (stopped || !tracker.isActive()) return;
      tracker.capture('desktop_memory_sample', {
        ...memorySnapshot(metrics(), rss), uptime_ms: Math.round(process.uptime() * 1000),
        platform: process.platform, arch: process.arch,
      }, { surface: 'desktop' });
    } catch { /* A process can disappear during enumeration. */ }
  }
  const first = setTimeout(() => {
    void sample();
    interval = setInterval(sample, 60_000);
    interval.unref?.();
  }, 30_000);
  first.unref?.();
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(interval);
  };
}
