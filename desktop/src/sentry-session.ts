// Adapted from OpenMotion's session-health.ts. A crashed process can't report
// its own end, so the next launch closes the previous release's session.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function readRecord(file: string) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

export function persist(file: string, data: unknown) {
  try {
    if (data === null) {
      rmSync(file, { force: true });
      rmSync(file + '.tmp', { force: true });
      return;
    }
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  } catch { /* Never block startup or shutdown. */ }
}

export function sessionHealth(dir: string, release: string, channel: string, send: (item: object) => void) {
  const file = path.join(dir, 'session.json');
  const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
  let current: { sid: string; started: string; errors: number; crashed: boolean; did: string; release: string; channel: string } | undefined;
  return {
    start(hasDump: (time: number) => boolean) {
      if (current) return;
      const prev = readRecord(file);
      const did = uuid.test(prev?.did) ? prev.did : randomUUID();
      if (uuid.test(prev?.sid) && Number.isFinite(Date.parse(prev.started)) &&
          /^opendesign-tv-desktop@\d+\.\d+\.\d+(?:-[\w.-]{1,64})?$/.test(prev.release) && prev.channel === channel) {
        const crashed = prev.crashed || (!prev.end && hasDump(Date.parse(prev.started)));
        send({
          sid: prev.sid, did, init: false, started: new Date(prev.started).toISOString(),
          timestamp: new Date(Date.parse(prev.end) || Date.now()).toISOString(),
          status: crashed ? 'crashed' : prev.end ? 'exited' : 'abnormal',
          errors: Number(prev.errors) || Number(crashed), attrs: { release: prev.release, environment: channel },
        });
      }
      current = { sid: randomUUID(), did, started: new Date().toISOString(), errors: 0, crashed: false, release, channel };
      persist(file, current);
      send({
        sid: current.sid, did, init: true, started: current.started, timestamp: current.started,
        status: 'ok', errors: 0, attrs: { release, environment: channel },
      });
    },
    error(fatal: boolean) {
      if (!current) return;
      current.errors++;
      current.crashed ||= fatal;
      persist(file, current);
    },
    end() {
      if (current) persist(file, { ...current, end: new Date().toISOString() });
    },
    forget() {
      current = undefined;
      persist(file, null);
    },
  };
}
