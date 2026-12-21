import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import manifest from './fl2va.json' with { type: 'json' };

export const receiptPath = (installDir) => path.join(installDir, 'verified-fl2va.json');

export function modelDirectory(installDir) {
  try {
    const { directory } = JSON.parse(readFileSync(receiptPath(installDir), 'utf8'));
    if (path.isAbsolute(directory)) return directory;
  } catch { /* First install */ }
  return path.join(installDir, 'models', 'MiniMax-H3');
}

export function fingerprint(file, expected) {
  const stat = lstatSync(file, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || stat.size !== BigInt(expected.size)) {
    throw new Error('Invalid FL2VA file size or type');
  }
  return [expected.sha256, stat.dev, stat.ino, stat.mtimeNs, stat.ctimeNs].join(':');
}

// h3.c loads every safetensors file in these directories, including stale shards.
export function checkInventory(directory) {
  const expected = new Set(manifest.files.map((item) => item.path));
  const dirs = new Set(manifest.files.map((item) => path.posix.dirname(item.path)));
  for (const dir of dirs) {
    for (const name of readdirSync(path.join(directory, dir))) {
      if (/\.(incomplete|part|tmp)$/i.test(name) ||
        (name.endsWith('.safetensors') && !expected.has(dir + '/' + name))) {
        throw new Error('Unexpected or incomplete FL2VA shard: ' + dir + '/' + name);
      }
    }
  }
}

// Doctor runs frequently. Require a previous full hash pass and invalidate its
// result on replacement, truncation or modification instead of re-reading 135 GiB.
export function verifiedWeights(installDir, directory) {
  try {
    const receipt = JSON.parse(readFileSync(receiptPath(installDir), 'utf8'));
    if (receipt.revision !== manifest.revision || directory !== receipt.directory) return false;
    checkInventory(directory);
    return manifest.files.every((item) =>
      fingerprint(path.join(directory, item.path), item) === receipt.files[item.path]);
  } catch {
    return false;
  }
}
