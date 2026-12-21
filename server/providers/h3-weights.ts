import { lstat, mkdir, statfs } from 'node:fs/promises';
import path from 'node:path';
import manifest from '../../scripts/local-h3/fl2va.json' with { type: 'json' };
import { checkInventory, fingerprint, modelDirectory, receiptPath } from '../../scripts/local-h3/weights.mjs';
import { atomicWrite } from '../agent-models/engine/io.ts';
import { downloadH3Artifact, H3NetworkError, matchesArtifact, regularFile } from './h3-download.ts';

export const totalWeightBytes = manifest.files.reduce((sum, file) => sum + file.size, 0);

export async function prepareWeights(
  installDir: string, selected: string | undefined, mirror: boolean, signal: AbortSignal,
  progress: (bytes: number) => void, offline = false, log: (line: string) => void = console.error,
) {
  const directory = selected ?? modelDirectory(installDir);
  if (!path.isAbsolute(directory) || /[;\r\n]/.test(directory)) throw new Error('Invalid model folder');
  const defaultDir = path.join(installDir, 'models', 'MiniMax-H3');
  // Never recreate a missing external mount point on the internal disk.
  if (directory === defaultDir) await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) throw new Error('Select a local model folder');
  // Only allow the known data paths. Refuse links within a selected folder.
  const dirs = new Set<string>();
  let remaining = 0;
  for (const file of manifest.files) {
    signal.throwIfAborted();
    let dir = directory;
    for (const segment of file.path.split('/').slice(0, -1)) {
      dir = path.join(dir, segment);
      if (dirs.has(dir)) continue;
      if (!offline) await mkdir(dir).catch((err) => { if (err.code !== 'EEXIST') throw err; });
      if (!(await lstat(dir)).isDirectory()) throw new Error('Unsafe FL2VA directory');
      dirs.add(dir);
    }
    const target = path.join(directory, file.path);
    const existing = await regularFile(target);
    const partial = await regularFile(target + '.part');
    if (existing?.size !== file.size) {
      const resumable = partial && partial.size <= file.size ? partial.size : 0;
      remaining += file.size - resumable;
    }
  }
  const disk = await statfs(directory);
  if (!offline && remaining && disk.bavail * disk.bsize < remaining + 1024 ** 3) {
    throw Object.assign(new Error('Insufficient space for FL2VA weights'), { code: 'ENOSPC' });
  }
  const files: Record<string, string> = {};
  let done = 0;
  for (const item of manifest.files) {
    signal.throwIfAborted();
    const target = path.join(directory, item.path);
    if (offline) {
      if (!(await matchesArtifact(target, item, signal))) throw new Error('Invalid offline weight: ' + item.path);
    } else {
      const url = `https://huggingface.co/MiniMaxAI/MiniMax-H3/resolve/${manifest.revision}/${item.path}`;
      const get = (url: string) => downloadH3Artifact(target, { ...item, url }, signal, (n) => progress(done + n));
      if (mirror) {
        try {
          await get(url.replace('huggingface.co', 'hf-mirror.com'));
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof H3NetworkError)) throw error;
          log(`hf-mirror.com: ${error.message}. Retrying ${item.path} from huggingface.co.`);
          await get(url);
        }
      } else await get(url);
    }
    files[item.path] = fingerprint(target, item);
    done += item.size;
    progress(done);
  }
  checkInventory(directory);
  signal.throwIfAborted();
  await atomicWrite(receiptPath(installDir), JSON.stringify({ revision: manifest.revision, directory, files }));
  return directory;
}
