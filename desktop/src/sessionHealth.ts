import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { OpenTvTracker } from '../../server/tracking.ts';
import { classifyTrackingError } from '../../shared/tracking-config.ts';
import { releaseVersion } from './desktopTracking.ts';

type Channel = 'stable' | 'candidate';
const stages = ['electron', 'sidecar', 'window'] as const;
type Stage = typeof stages[number];
type State = Stage | 'running' | 'exited' | 'crashed';
type Session = {
  sessionId: string;
  startedAt: number;
  current_version: string;
  release_channel: Channel;
  arch: string;
  state: State;
};

// Only inspect file metadata for an unclean exit. Never read or send a dump.
// Crashpad uses reports on Windows and pending/completed on Unix.
function hasDump(dir: string, start: number, end: number): boolean {
  for (const name of ['', 'reports', 'pending', 'completed']) {
    const folder = path.join(dir, name);
    try {
      for (const file of readdirSync(folder, { withFileTypes: true })) {
        if (!file.isFile() || !file.name.endsWith('.dmp')) continue;
        try {
          const time = statSync(path.join(folder, file.name)).mtimeMs;
          if (time >= start && time < end) return true;
        } catch { /* Crashpad may have removed the file. */ }
      }
    } catch { /* This platform may not have a dump directory. */ }
  }
  return false;
}

export function createSessionHealth(
  tracker: Pick<OpenTvTracker, 'capture' | 'isActive' | 'flush'>,
  userData: string, version: string, channel: Channel,
  elapsed = () => Math.round(process.uptime() * 1000),
) {
  const marker = path.join(userData, 'desktop-session.json');
  const start = Date.now() - elapsed();
  const current: Session = {
    sessionId: randomUUID(), startedAt: start, current_version: releaseVersion(version) ?? 'unknown',
    release_channel: channel, arch: process.arch, state: 'electron',
  };
  let active = tracker.isActive();

  function forget() {
    active = false;
    try { unlinkSync(marker); } catch { /* No record to remove. */ }
  }

  function persist(state: State) {
    current.state = state;
    if (!active) return;
    if (!tracker.isActive()) return forget();
    const tmp = marker + '.' + current.sessionId + '.tmp';
    try {
      writeFileSync(tmp, JSON.stringify(current), { mode: 0o600, flag: 'wx' });
      renameSync(tmp, marker);
    } catch {
      try { unlinkSync(tmp); } catch { /* Best effort. */ }
      // Avoid re-reporting stale state when a write fails.
      try { unlinkSync(marker); } catch { /* Read-only profile. */ }
    }
  }

  function capture(session: Session, event: 'desktop_launch_finished' | 'desktop_session_ended', facts: Record<string, unknown>) {
    if (!active) return;
    if (!tracker.isActive()) return forget();
    tracker.capture(event, {
      current_version: session.current_version, release_channel: channel, arch: session.arch,
      platform: process.platform, ...facts,
    }, { surface: 'desktop', sessionId: session.sessionId });
  }

  function consumePrevious() {
    if (!active) return forget();
    try {
      const raw = readFileSync(marker, 'utf8');
      unlinkSync(marker);
      const previous: Session = JSON.parse(raw);
      const previousVersion = releaseVersion(previous.current_version);
      if (previous.release_channel !== channel || !previousVersion ||
          !['x64', 'arm64', 'ia32', 'arm'].includes(previous.arch) ||
          !Number.isSafeInteger(previous.startedAt) || previous.startedAt <= 0 ||
          typeof previous.sessionId !== 'string' ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(previous.sessionId)) return;
      previous.current_version = previousVersion;
      const stage = stages.find(value => value === previous.state);
      if (stage) {
        // The main process disappeared before the launch promise settled.
        capture(previous, 'desktop_launch_finished', {
          outcome: 'failure', failure_stage: stage, error_category: 'interrupted',
        });
      } else if (['running', 'exited', 'crashed'].includes(previous.state)) {
        const crashpad = path.join(userData, 'Crashpad');
        const uploadDir = channel === 'stable' ? 'upload-stable' : 'upload-candidate-prod';
        const crashed = previous.state === 'crashed' ||
          (previous.state === 'running' && [crashpad, path.join(crashpad, uploadDir)]
            .some(dir => hasDump(dir, previous.startedAt, start)));
        capture(previous, 'desktop_session_ended', {
          status: crashed ? 'crashed' : previous.state === 'exited' ? 'exited' : 'abnormal',
        });
      }
    } catch { /* First launch, invalid or unavailable record. */ }
  }

  consumePrevious();
  persist('electron');
  const timing: { electron_ready_ms?: number; sidecar_ready_ms?: number; window_revealed_ms?: number } = {};
  let loaded = false;
  let finished = false;

  function ready() {
    // ready-to-show may precede loadURL resolution (including an error page).
    if (finished || !loaded || timing.window_revealed_ms === undefined) return;
    finished = true;
    persist('running');
    capture(current, 'desktop_launch_finished', { outcome: 'success', duration_ms: elapsed(), ...timing });
  }

  // Closing the last window on macOS can leave a running app alive.
  function cancelLaunch() {
    if (finished) return;
    finished = true;
    forget();
  }

  function fail(error: unknown) {
    if (finished) return;
    finished = true;
    capture(current, 'desktop_launch_finished', {
      outcome: 'failure', failure_stage: current.state, error_category: classifyTrackingError(error),
      duration_ms: elapsed(), ...timing,
    });
    forget();
  }

  return {
    electronReady() {
      if (finished || current.state !== 'electron') return;
      timing.electron_ready_ms = elapsed();
      persist('sidecar');
    },
    sidecarReady() {
      if (finished || current.state !== 'sidecar') return;
      timing.sidecar_ready_ms = elapsed();
      persist('window');
    },
    windowRevealed() {
      if (finished) return;
      timing.window_revealed_ms ??= elapsed();
      ready();
    },
    loaded() { loaded = true; ready(); },
    rendererGone(reason: string) {
      if (reason !== 'crashed' && reason !== 'oom') return;
      if (!finished) return new Error('Renderer crashed');
      if (current.state === 'running') persist('crashed');
    },
    cancelLaunch,
    end() {
      if (!finished) return cancelLaunch();
      if (current.state === 'running' || current.state === 'crashed') {
        persist(current.state === 'crashed' ? 'crashed' : 'exited');
      }
    },
    async failed(error: unknown) {
      fail(error);
      if (tracker.isActive()) await tracker.flush(1000);
    },
  };
}
