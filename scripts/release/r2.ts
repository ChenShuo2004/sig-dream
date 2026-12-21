import { spawnSync } from 'node:child_process';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { channelObjects, compareVersions, partial, setFloor, type Rollout } from './channel.ts';
import { sha256, type Manifest } from './manifest.ts';

const testInstallScriptPath = fileURLToPath(new URL('./install-test-mac.sh', import.meta.url));

type Headers = { contentType: string; cacheControl?: string; contentDisposition?: string };

export interface Store {
  get(key: string, path: string): string | undefined;
  put(key: string, path: string, etag?: string, headers?: Headers): void;
  copy(source: string, key: string, headers: Headers): void;
  check(url: string, size: number): Promise<void>;
}

export async function downloadPublic(url: URL, path: string, optional = false): Promise<void | false> {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(180_000) });
  if (optional && response.status === 404) return false;
  if (!response.ok || !response.body) throw new Error(`Cannot read ${url.pathname} (HTTP ${response.status})`);
  await pipeline(response.body, createWriteStream(path));
}

export function r2Store(bucket: string, endpoint: string): Store {
  function aws(operation: string, key: string, ...args: string[]) {
    const result = spawnSync('aws', [
      's3api', operation, '--bucket', bucket, '--key', key, '--endpoint-url', endpoint,
      '--region', 'auto', '--output', 'json', ...args,
    ], { encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status === 0) return JSON.parse(result.stdout);
    if (operation === 'get-object' && /\(NoSuchKey\)/.test(result.stderr)) return;
    throw new Error(`R2 ${operation} failed for ${key} (${result.stderr.match(/\(\w+\)/)?.[0] ?? result.status})`);
  }
  function metadata(headers: Headers) {
    const args = ['--content-type', headers.contentType];
    if (headers.cacheControl) args.push('--cache-control', headers.cacheControl);
    if (headers.contentDisposition) args.push('--content-disposition', headers.contentDisposition);
    return args;
  }
  return {
    get(key, path) {
      const result = aws('get-object', key, path);
      if (result && !result.ETag) throw new Error(`Missing ETag for ${key}`);
      return result?.ETag;
    },
    put(key, path, etag, headers = { contentType: 'application/octet-stream', contentDisposition: 'attachment' }) {
      aws('put-object', key, '--body', path, ...metadata(headers), ...(etag ? ['--if-match', etag] : ['--if-none-match', '*']));
    },
    copy(source, key, headers) {
      aws('copy-object', key, '--copy-source', `${bucket}/${source}`, '--metadata-directive', 'REPLACE', ...metadata(headers));
    },
    async check(url, size) {
      const response = await fetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(30_000) });
      if (!response.ok || Number(response.headers.get('content-length')) !== size) {
        throw new Error(`Public size check failed for ${url} (HTTP ${response.status})`);
      }
    },
  };
}

export function latestKey(manifest: Manifest) {
  return `opentv/desktop/${manifest.channel}/latest.json`;
}

export function installScriptKey(manifest: Manifest) {
  return `opentv/desktop/${manifest.channel}/install.sh`;
}

export async function publish(manifest: Manifest, dir: string, store: Store, latestRelease = true, percentage?: Rollout, minVersion?: string) {
  const previous = join(dir, 'previous');
  const key = latestKey(manifest);
  const etag = latestRelease ? store.get(key, previous) : undefined;
  let currentVersion: string | undefined;
  if (etag) {
    const current = JSON.parse(readFileSync(previous, 'utf8'));
    if (typeof current.version !== 'string' || current.channel !== manifest.channel ||
        !Number.isFinite(Date.parse(current.publishedAt))) throw new Error('Invalid existing latest.json');
    currentVersion = current.version;
    if (latestRelease && current.revokedVersions?.includes(manifest.version)) throw new Error('Cannot republish a revoked version');
    if (current.revokedVersions) manifest.revokedVersions = current.revokedVersions;
    if (current.minVersion && compareVersions(current.version, manifest.version) <= 0) setFloor(manifest, current.minVersion);
    // An alias can change latest.json even when all versioned files are byte-identical.
    if (currentVersion === manifest.version && current.tag !== manifest.tag) {
      throw new Error(`Refusing to overwrite ${key} with another tag for ${currentVersion}`);
    }
  }
  const newerVersion = currentVersion !== undefined && compareVersions(currentVersion, manifest.version) > 0;
  if (minVersion && partial(percentage)) throw new Error('Set min_version only at full rollout');
  setFloor(manifest, minVersion);
  for (const file of manifest.files) {
    const fileKey = new URL(file.url).pathname.slice(1);
    const fileEtag = store.get(fileKey, previous);
    // Multipart ETags guard against concurrent writes but do not identify the bytes.
    if (!fileEtag || await sha256(previous) !== file.sha256) {
      if (fileEtag) throw new Error(`Refusing to overwrite ${fileKey}`);
      store.put(fileKey, join(dir, 'files', file.name), fileEtag);
    }
    await store.check(file.url, file.size);
  }
  if (!latestRelease) return 'Kept newer GitHub release pointers';
  if (newerVersion) return 'Kept newer latest.json';
  const objects = channelObjects(manifest, join(dir, 'files'), percentage);
  if (partial(percentage)) {
    if (!etag) throw new Error('Staging requires an existing full release');
    const staged = 'opentv/desktop/' + manifest.channel + '/rollout.json';
    const path = join(dir, 'rollout.json');
    writeFileSync(path, JSON.stringify(manifest));
    store.put(staged, path, store.get(staged, previous), { contentType: 'application/json', cacheControl: 'no-cache' });
    writePointers(manifest, objects, dir, store, etag, 'feeds');
    return 'Staged updater feeds only';
  }
  writePointers(manifest, objects, dir, store, etag, 'publish');
  return `Updated ${key}, ${objects.copies.length} downloads and ${objects.feeds.length} updater feeds`;
}

export function writePointers(manifest: Manifest, { copies, feeds }: ReturnType<typeof channelObjects>,
  dir: string, store: Store, etag: string | undefined, mode: 'publish' | 'rollback' | 'feeds') {
  const previous = join(dir, 'previous');
  // Claim the version conditionally before changing any aliases. A partial
  // failure can be repaired by replaying this tag, never by an older tag.
  if (mode !== 'feeds') {
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
    store.put(latestKey(manifest), join(dir, 'latest.json'), etag, { contentType: 'application/json', cacheControl: 'no-cache' });
  }
  if (mode === 'publish' && manifest.channel === 'test') {
    const scriptKey = installScriptKey(manifest);
    const scriptEtag = store.get(scriptKey, previous);
    store.put(scriptKey, testInstallScriptPath, scriptEtag, {
      contentType: 'text/x-shellscript; charset=utf-8', cacheControl: 'no-cache',
    });
  }
  if (mode !== 'feeds') {
    for (const copy of copies) store.copy(copy.source, copy.key, copy.headers);
  }
  for (const feed of feeds) {
    const path = join(dir, feed.name);
    writeFileSync(path, feed.body);
    store.put(feed.key, path, store.get(feed.key, previous), feed.headers);
  }
  // Retire the candidate only once both public feeds have been restored.
  if (mode !== 'feeds') {
    const key = `opentv/desktop/${manifest.channel}/rollout.json`;
    const rolloutEtag = store.get(key, previous);
    if (rolloutEtag) {
      const path = join(dir, 'rollout.json');
      writeFileSync(path, JSON.stringify({ active: false }));
      store.put(key, path, rolloutEtag, { contentType: 'application/json', cacheControl: 'no-cache' });
    }
  }
}
