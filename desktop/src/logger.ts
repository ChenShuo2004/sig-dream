import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { classifyTrackingError } from '../../shared/tracking-config.ts';

export const streams = ['main', 'sidecar', 'renderer', 'updater'] as const;
type Stream = typeof streams[number];
const levels = ['debug', 'info', 'warn', 'error'] as const;
type Level = typeof levels[number];
export const maxBytes = 2 * 1024 * 1024;
export const logFiles = [
  ...streams.flatMap(stream => [stream + '.log', stream + '.previous.log']),
  'sidecar.1.log', 'sidecar.2.log',
];

export function redactDesktopText(text: string) {
  const sanitized = text.replace(/(?:https?|file):\/\/\S+|(?:[A-Za-z]:)?[/\\][^\r\n]*/gi, '[path]')
    .replace(/(?<![a-z0-9_-])[a-z0-9_-]*?(?:authorization|cookie|password|secret|api[_-]?key|token|prompt|dialogue|script)\b["']?\s*[:=].*/gi, '[redacted]')
    .replace(/\b(?:Bearer\s+|Basic\s+|sk[-_]|eyJ|gh[pousr]_|github_pat_|AKIA)\S+/gi, '[redacted]');
  return sanitized.includes('@') ? sanitized.replace(/\S{1,128}@\S+/g, '[email]') : sanitized;
}

// Process output can contain arbitrary scripts, multi-line prompts and split credentials.
// Project it to known signals before writing anything, even in debug mode.
function signal(value: unknown) {
  const text = value instanceof Error
    ? String((value as NodeJS.ErrnoException).code ?? '').slice(0, 64) + ' ' + value.message.slice(0, 4096)
    : typeof value === 'string' ? value.slice(0, 4096) : '';
  const code = /\b(ENOSPC|EACCES|EPERM|EADDRINUSE|EROFS|EMFILE|ENOENT|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|ENOMEM)\b/.exec(text);
  if (code) return code[1];
  if (/^OpenTV server listening/m.test(text)) return 'listening';
  if (/^Differential download:/.test(text)) return 'differential';
  if (/^Cannot download differentially/.test(text)) return 'full_fallback';
  if (/^Checking for update/.test(text)) return 'checking';
  if (/^Downloading update/.test(text)) return 'downloading';
  return classifyTrackingError(text || value);
}

export class DesktopLogger {
  readonly dir: string;
  private readonly threshold: number;
  private readonly limit: number;
  private readonly recent = new Map<string, number>();

  constructor(dir: string, level = process.env.OPENTV_LOG_LEVEL, limit = maxBytes) {
    this.dir = dir;
    this.limit = limit;
    this.threshold = levels.includes(level as Level) ? levels.indexOf(level as Level) : 1;
    try { mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* read-only profile */ }
    for (const stream of streams) this.previous(stream);
  }

  private previous(stream: Stream) {
    try {
      renameSync(path.join(this.dir, stream + '.log'), path.join(this.dir, stream + '.previous.log'));
    } catch { /* Missing or locked. Keep appending to the original file. */ }
  }

  state(file: 'session-state.json' | 'crash-marker.json' | 'gpu-info.json', value: unknown) {
    try {
      const target = path.join(this.dir, file);
      if (existsSync(target) && !lstatSync(target).isFile()) return;
      writeFileSync(target, JSON.stringify(value), { mode: 0o600 });
    } catch { /* Diagnostics must survive ENOSPC/EMFILE. */ }
  }

  // Only internal event labels and already validated metadata belong here.
  log(stream: Stream, level: Level, event: string, fields?: object) {
    if (levels.indexOf(level) < this.threshold) return;
    try {
      const line = new Date().toISOString() + ' ' + level + ' ' +
        redactDesktopText(event + (fields ? ' ' + JSON.stringify(fields) : '')).slice(0, 4096) + '\n';
      const file = path.join(this.dir, stream + '.log');
      const stat = existsSync(file) ? lstatSync(file) : undefined;
      if (stat && !stat.isFile()) return;
      if (stat && stat.size + Buffer.byteLength(line) > this.limit) {
        if (stream === 'sidecar') {
          const older = path.join(this.dir, 'sidecar.1.log');
          if (existsSync(older)) renameSync(older, path.join(this.dir, 'sidecar.2.log'));
          renameSync(file, older);
        } else {
          // Keep the previous launch intact and bound each current stream.
          const previous = stat.size <= this.limit ? readFileSync(file) : Buffer.alloc(0);
          const newline = previous.indexOf(10, Math.floor(previous.length / 2));
          writeFileSync(file, newline < 0 ? '' : previous.subarray(newline + 1), { mode: 0o600 });
        }
      }
      appendFileSync(file, line, { mode: 0o600 });
    } catch { /* Never turn a logging failure into a process failure. */ }
  }

  output(stream: 'sidecar' | 'updater', level: Level, value: unknown) {
    try {
      const category = signal(value);
      const key = stream + level + category;
      if (Date.now() - (this.recent.get(key) ?? 0) < 1000) return;
      this.recent.set(key, Date.now());
      this.log(stream, level, 'output', { category });
    } catch { /* Ignore malformed log arguments. */ }
  }

  updater = {
    debug: (v: unknown) => this.output('updater', 'debug', v),
    info: (v: unknown) => this.output('updater', 'info', v),
    warn: (v: unknown) => this.output('updater', 'warn', v),
    error: (v: unknown) => this.output('updater', 'error', v),
  };
}
