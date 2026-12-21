import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { lstat, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { directorySafe, managedNames, managedTemplateCache, reserveH3 } from '../../server/storage-maintenance.ts';
import { receiptPath, verifiedWeights } from '../../scripts/local-h3/weights.mjs';
import { API_ENV } from '../../shared/api-environment.ts';
import { storageGroups, type StorageGroup, type StorageRow } from '../../shared/storage.ts';

interface Paths {
  home: string;
  profile: string;
  projects: string;
  logs: string;
  temp: string;
  cache: string;
  runtime: string;
}

export function storageLayout(paths: Paths) {
  const data = path.join(paths.home, '.opentv');
  return {
    formatVersion: 1,
    profile: paths.profile,
    runtime: paths.runtime,
    roots: {
      projects: [paths.projects],
      models: [path.join(data, 'local-h3', 'models', 'MiniMax-H3')],
      templates: [path.join(paths.cache, 'template-bundles')],
      vision: [path.join(paths.temp, 'opentv-vision-face-cluster-v1')],
      logs: [paths.logs, path.join(data, 'logs')],
      crashes: [path.join(paths.profile, 'Crashpad')],
    },
  };
}

// The manifest records the installed layout. Never use paths from disk as
// cleanup authority. A newer or corrupt manifest makes this version read-only.
function ensureLayout(paths: Paths, startup = false): boolean {
  const file = path.join(paths.profile, 'layout.json');
  try {
    const info = lstatSync(file, { throwIfNoEntry: false });
    const layout = storageLayout(paths);
    if (info) {
      if (!info.isFile()) return false;
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      if (manifest.formatVersion !== 1) return false;
      if (!startup || JSON.stringify(manifest) === JSON.stringify(layout)) return true;
    }
    // Stage even the first write so a disk-full error leaves no broken manifest.
    const tmp = file + '.' + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(layout, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
    return true;
  } catch {
    return false;
  }
}

function managed(group: StorageGroup, relative: string, index: number) {
  switch (group) {
    case 'projects': return false;
    case 'models': return managedNames.models.test(relative);
    case 'templates':
    case 'vision': return managedNames[group].test(relative);
    case 'logs': return index === 0
      ? /^(?:main|renderer|sidecar|electron_debug|chrome_debug|latest|previous)\.log(?:\.1)?$/.test(relative)
      : /^local-h3\.log(?:\.1)?$/.test(relative);
    case 'crashes': return /^(?:(?:reports|completed|pending)\/)?[a-f0-9-]{36}\.dmp$/i.test(relative);
  }
}

interface Entry {
  file: string;
  ino: number;
  dev: number;
  size: number;
  mtimeMs: number;
}

async function inspect(paths: Paths, group: StorageGroup, writable: boolean) {
  const roots = storageLayout(paths).roots[group];
  // Match automatic retention. A custom cache may belong to other tools.
  if (group === 'templates' && paths.cache !== managedTemplateCache(paths.home, API_ENV)) writable = false;
  const row: StorageRow = { group, bytes: 0, reclaimable: 0, partial: false, available: false };
  const files: Entry[] = [];
  let folder: string | undefined;
  for (const [index, root] of roots.entries()) {
    try {
      if (group !== 'projects' && !await directorySafe(root, paths)) {
        row.partial = true;
        continue;
      }
      if (!(await lstat(root)).isDirectory()) {
        row.partial = true;
        continue;
      }
      const before = row.bytes;
      const stack = [root];
      let marker: Entry | undefined;
      const candidates: Entry[] = [];
      while (stack.length) {
        const dir = stack.pop()!;
        if (!(await lstat(dir)).isDirectory()) throw new Error('Storage changed');
        const entries = await readdir(dir, { withFileTypes: true });
        if (group !== 'projects' && entries.some(entry => entry.name === 'project.json')) {
          row.partial = true;
          continue;
        }
        for (const entry of entries) {
          const file = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            stack.push(file);
            continue;
          }
          if (!entry.isFile()) {
            if (entry.isSymbolicLink()) row.partial = true;
            continue;
          }
          const stat = await lstat(file);
          if (!stat.isFile()) continue;
          row.bytes += stat.size;
          if (!writable || group === 'projects' || stat.nlink !== 1) continue;
          const relative = path.relative(root, file).split(path.sep).join('/');
          const { ino, dev, size, mtimeMs } = stat;
          const item = { file, ino, dev, size, mtimeMs };
          if (group === 'models' && relative === '.fl2va-complete') marker = item;
          else if (managed(group, relative, index)) candidates.push(item);
        }
      }
      if (group === 'models' && candidates.length) {
        const install = path.join(paths.home, '.opentv', 'local-h3');
        const receipt = lstatSync(receiptPath(install), { throwIfNoEntry: false });
        // New installs carry a fingerprint receipt. Never fall back to an old
        // completion marker if that receipt is stale or points to another disk.
        const complete = receipt
          ? receipt.isFile() && receipt.nlink === 1 && !row.partial && verifiedWeights(install, root)
          : Boolean(marker);
        if (!complete) candidates.length = 0;
      }
      if (candidates.length) {
        if (marker) candidates.push(marker); // Leave the marker for retries after partial failure.
        for (const entry of candidates) {
          files.push(entry);
          row.reclaimable += entry.size;
        }
      }
      if (!folder || before === 0) folder = root;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') row.partial = true;
    }
  }
  row.available = Boolean(folder);
  return { row, files, folder };
}

export function createInventory(paths: Paths) {
  ensureLayout(paths, true);
  return {
    async scan() {
      const writable = ensureLayout(paths);
      return Promise.all(storageGroups.map(async group => (await inspect(paths, group, writable)).row));
    },
    async folder(group: StorageGroup) {
      return (await inspect(paths, group, false)).folder;
    },
    async clean(group: StorageGroup, confirm: (bytes: number) => Promise<boolean>) {
      if (group === 'projects' || !ensureLayout(paths)) throw new Error('Read-only storage');
      const { row, files } = await inspect(paths, group, true);
      if (!row.reclaimable || !await confirm(row.reclaimable)) return;
      const release = group === 'logs' || group === 'models' ? await reserveH3('clean', paths.home) : undefined;
      try {
        if (!ensureLayout(paths)) throw new Error('Read-only storage');
        // Check the same files again after the native prompt. Never recursively
        // remove a directory or touch files created while waiting for consent.
        const verified = await inspect(paths, group, true);
        const current = new Map(verified.files.map(entry => [entry.file, entry]));
        for (const entry of files) {
          const next = current.get(entry.file);
          if (!next || next.ino !== entry.ino || next.dev !== entry.dev ||
              next.size !== entry.size || next.mtimeMs !== entry.mtimeMs) throw new Error('Storage changed');
        }
        for (const entry of files) {
          if (!await directorySafe(path.dirname(entry.file), paths)) throw new Error('Unsafe directory');
          const stat = await lstat(entry.file);
          if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== entry.dev || stat.ino !== entry.ino ||
              stat.size !== entry.size || stat.mtimeMs !== entry.mtimeMs) throw new Error('Storage changed');
          await unlink(entry.file);
        }
      } finally {
        await release?.();
      }
    },
  };
}
