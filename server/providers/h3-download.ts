import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, rm } from 'node:fs/promises';
import { renameWithRetry } from '../rename-with-retry.ts';

export interface H3Artifact {
  size: number;
  sha256: string;
  url: string;
}

const hosts = new Set([
  'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com',
  'huggingface.co', 'hf-mirror.com', 'cdn-lfs.huggingface.co', 'cdn-lfs.hf.co',
  'us.aws.cdn.hf.co', 'eu.aws.cdn.hf.co', 'cdn-lfs-us-1.hf.co', 'cas-bridge.xethub.hf.co', 'cas-bridge-direct.xethub.hf.co',
]);

// These redirects are specific to the China weight mirror. Do not expand
// the trust scope of executable downloads or accept arbitrary subdomains.
const mirrorHosts = new Set([
  'cdn-lfs-us-1.hf-mirror.com', 'cdn-lfs.hf-mirror.com', 'cas-bridge.xethub.hf-mirror.com', 'hf-cdn.sufy.com',
]);

export class H3NetworkError extends Error {}

async function request(url: URL, offset: number, signal: AbortSignal) {
  const mirror = url.hostname === 'hf-mirror.com';
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !(hosts.has(url.hostname) || (mirror && mirrorHosts.has(url.hostname)))) {
      throw new H3NetworkError('Untrusted H3 download origin');
    }
    const response = await fetch(url, {
      signal, redirect: 'manual',
      headers: { 'Accept-Encoding': 'identity', ...(offset ? { Range: `bytes=${offset}-` } : {}) },
    }).catch((cause) => {
      signal.throwIfAborted();
      throw new H3NetworkError('H3 request failed', { cause });
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) throw new H3NetworkError('Missing H3 redirect location');
    if (!URL.canParse(location, url)) throw new H3NetworkError('Invalid H3 redirect');
    url = new URL(location, url);
  }
  throw new H3NetworkError('Too many H3 redirects');
}

export async function regularFile(file: string) {
  const info = await lstat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
    return undefined;
  });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('Unsafe H3 file');
  return info;
}

export async function matchesArtifact(file: string, artifact: Pick<H3Artifact, 'size' | 'sha256'>, signal: AbortSignal) {
  const before = await regularFile(file);
  if (before?.size !== artifact.size) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal, highWaterMark: 1024 * 1024 })) hash.update(chunk);
  const after = await regularFile(file);
  return before.ino === after?.ino && before.ctimeMs === after.ctimeMs && hash.digest('hex') === artifact.sha256;
}

// Caller holds the installation lock. Keep incomplete bytes on abort/network
// errors, and keep the previous version until its replacement passes all checks.
export async function downloadH3Artifact(
  file: string, artifact: H3Artifact, signal: AbortSignal,
  progress: (bytes: number) => void, verifySignature?: (file: string, signal: AbortSignal) => Promise<void>,
) {
  signal.throwIfAborted();
  if (await matchesArtifact(file, artifact, signal)) {
    await verifySignature?.(file, signal);
    progress(artifact.size);
    return;
  }
  // Windows chooses a trust provider based on the filename extension.
  const partial = file + (verifySignature ? '.part.exe' : '.part');
  let offset = (await regularFile(partial))?.size ?? 0;
  if (offset > artifact.size) {
    await rm(partial);
    offset = 0;
  }
  if (offset < artifact.size) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new H3NetworkError('H3 download stalled')), 60_000);
    const transfer = AbortSignal.any([signal, timeout.signal]);
    try {
      const response = await request(new URL(artifact.url), offset, transfer);
      try {
        if (response.status === 200) offset = 0;
        else if (response.status !== 206 || !offset ||
          response.headers.get('content-range') !== `bytes ${offset}-${artifact.size - 1}/${artifact.size}`) {
          throw new H3NetworkError(`Unexpected H3 download response (HTTP ${response.status})`);
        }
        const length = response.headers.get('content-length');
        if (!response.body || (length !== null && Number(length) !== artifact.size - offset)) {
          throw new H3NetworkError('Incorrect H3 content length');
        }
        const handle = await open(partial, offset ? 'a' : 'w', 0o600);
        const reader = response.body.getReader();
        let oversized = false;
        try {
          while (true) {
            const chunk = await reader.read().catch((cause) => {
              transfer.throwIfAborted();
              throw new H3NetworkError('H3 transfer interrupted', { cause });
            });
            transfer.throwIfAborted();
            if (chunk.done) break;
            timer.refresh();
            if (offset + chunk.value.length > artifact.size) {
              oversized = true;
              throw new Error('Oversized H3 download');
            }
            await handle.writeFile(chunk.value);
            offset += chunk.value.length;
            progress(offset);
          }
        } finally {
          reader.releaseLock();
          await handle.close();
          if (oversized) await rm(partial, { force: true });
        }
      } finally {
        await response.body?.cancel().catch(() => undefined);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (offset !== artifact.size) throw new H3NetworkError('Incomplete H3 download. Retry to resume.');
  if (!(await matchesArtifact(partial, artifact, signal))) {
    await rm(partial, { force: true });
    throw new Error('H3 SHA-256 mismatch. Retry to download a fresh copy.');
  }
  await verifySignature?.(partial, signal);
  await renameWithRetry(partial, file, { assertLocked: () => signal.throwIfAborted() });
}
