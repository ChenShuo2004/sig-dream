import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Fault } from '../../shared/desktop-fault.ts';
import { persist, readRecord, sessionHealth } from './sentry-session.ts';

export function endpoints(dsn: string) {
  try {
    const url = new URL(dsn);
    if (url.protocol !== 'https:' || !/^[a-zA-Z0-9_-]+$/.test(url.username) ||
        url.password || url.search || url.hash || !/\/\d+$/.test(url.pathname)) return;
    const base = url.origin + url.pathname.replace(/\/(\d+)$/, '/api/$1');
    return { envelope: base + '/envelope/', key: url.username, minidump: base + '/minidump/?sentry_key=' + url.username };
  } catch { return; }
}

export type Role = 'main' | 'sidecar' | 'renderer' | 'gpu' | 'child';
type Pending = { at: number; id: string; type: 'session' | 'event'; payload: object };

// OpenMotion-style envelope transport. Queue *before* fetch so fatal events
// survive immediate process termination. Never enqueue raw exception text.
export function createReporter(options: {
  dsn: string; version: string; channel: string; dir: string; ids: Record<string, string>;
  allowed: () => boolean; hasDump: (since: number) => boolean; transport?: typeof fetch;
}) {
  const { channel, ids } = options;
  const release = 'opendesign-tv-desktop@' + options.version;
  const target = endpoints(options.dsn);
  const key = createHash('sha256').update(options.dsn).digest('hex').slice(0, 16);
  const dir = path.join(options.dir, channel);
  const file = path.join(dir, 'outbox.json');
  const enabled = () => Boolean(target && options.allowed());
  const budgetFile = path.join(dir, 'attempts.json');
  const attempts: number[] = [];
  const breadcrumbs: object[] = [];
  let queue: Pending[] = [];
  let active = false;
  let sending: Promise<void> | undefined;
  let controller = new AbortController();
  const save = () => persist(file, queue.length ? { key, queue } : null);

  async function drain() {
    while (target && queue.length && enabled()) {
      const item = queue[0];
      const now = Date.now();
      while (attempts.length && attempts[0] <= now - 60000) attempts.shift();
      if (attempts.length >= 20) return;
      attempts.push(now);
      // A crash loop can restart the main process many times in one minute.
      persist(budgetFile, attempts);
      const header = { sent_at: new Date(now).toISOString(), event_id: item.type === 'event' ? item.id : undefined };
      const body = [header, { type: item.type }, item.payload].map(part => JSON.stringify(part)).join('\n') + '\n';
      try {
        const response = await (options.transport ?? fetch)(target.envelope, {
          method: 'POST', redirect: 'error', body,
          headers: {
            'Content-Type': 'application/x-sentry-envelope',
            'X-Sentry-Auth': 'Sentry sentry_version=7, sentry_key=' + target.key,
          },
          signal: AbortSignal.any([AbortSignal.timeout(3000), controller.signal]),
        });
        if (response.status >= 500 || response.status === 429) return;
      } catch { return; }
      queue = queue.filter(entry => entry !== item);
      save();
    }
  }

  function send(type: Pending['type'], payload: object, id = randomUUID().replaceAll('-', '')) {
    if (!enabled()) return;
    queue = [...queue.slice(-19), { at: Date.now(), id, type, payload }];
    save();
    sending ??= drain().finally(() => { sending = undefined; });
  }

  const session = sessionHealth(dir, release, channel, payload => send('session', payload));
  function sync() {
    if (!enabled()) {
      controller.abort();
      active = false;
      queue = [];
      breadcrumbs.length = 0;
      attempts.length = 0;
      persist(budgetFile, null);
      session.forget();
      save();
    } else if (!active) {
      active = true;
      controller = new AbortController();
      const recent = readRecord(budgetFile);
      if (Array.isArray(recent)) {
        const now = Date.now();
        attempts.push(...recent.slice(-20).filter(at => Number.isFinite(at) && at <= now && at > now - 60000));
      }
      const saved = readRecord(file);
      if (saved?.key === key && Array.isArray(saved.queue)) {
        queue = saved.queue.slice(-20).filter((item: Pending) =>
          item && ['event', 'session'].includes(item.type) && item.at <= Date.now() && Date.now() - item.at < 7 * 86400000);
      }
      session.start(options.hasDump);
    }
  }

  return {
    sync,
    end() { if (enabled()) session.end(); else sync(); },
    flush: () => sending,
    capture(role: Role, reason: string, fault: Fault, incidentId: string, fatal: boolean) {
      sync();
      if (!active) return;
      session.error(fatal);
      const event_id = randomUUID().replaceAll('-', '');
      const frames = fault.locations.map(({ file, line, column }) => ({
        filename: 'app:///' + file, abs_path: 'app:///' + file, lineno: line, colno: column, in_app: true,
      })).reverse();
      const images = [...new Set(fault.locations.map(loc => loc.file))].map(file => ({
        type: 'sourcemap', code_file: 'app:///' + file, debug_id: ids[file],
      }));
      const timestamp = Date.now() / 1000;
      send('event', {
        event_id, timestamp, release, environment: channel, platform: 'javascript', level: fatal ? 'fatal' : 'error',
        tags: { process_role: role, incident_id: incidentId, release_channel: channel,
          host_platform: process.platform, host_arch: process.arch, shell_version: options.version },
        contexts: { runtime: { name: 'Electron', version: process.versions.electron } },
        exception: { values: [{ type: fault.name, value: reason, stacktrace: { frames } }] },
        debug_meta: { images }, breadcrumbs: breadcrumbs.slice(),
      }, event_id);
      breadcrumbs.push({ timestamp, category: role, message: reason });
      if (breadcrumbs.length > 50) breadcrumbs.shift();
    },
  };
}
