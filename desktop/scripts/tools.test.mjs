import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';
import { findExecutable, localPath, pathCandidates } from '../../server/executables.ts';
import { videoEncoderArgs } from '../../server/media/ffmpeg.ts';

async function temporaryDir(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv tools-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('Windows accepts quoted drive paths and rejects UNC, rooted and relative entries', () => {
  for (const entry of ['', '.', 'relative', 'C:relative', '/opt/bin', '\\rooted', '\\\\host\\share', '//host/share']) {
    assert.equal(localPath(entry, 'win32'), undefined);
  }
  assert.deepEqual(pathCandidates(['ffmpeg.exe', 'vela.exe'],
    ' . ;"\\\\host\\share";  "C:\\Program Files\\Tools" ;bin;D:/Other', 'win32'), [
    'C:\\Program Files\\Tools\\ffmpeg.exe', 'C:\\Program Files\\Tools\\vela.exe',
    'D:\\Other\\ffmpeg.exe', 'D:\\Other\\vela.exe',
  ]);
  assert.deepEqual(pathCandidates(['vela'], 'bin:.:/opt/bin::', 'linux'), ['/opt/bin/vela']);
});

test('a directory named like a tool is never executable', async t => {
  const dir = path.join(await temporaryDir(t), 'ffprobe');
  await mkdir(dir);
  assert.equal(await findExecutable([dir]), undefined);
  assert.equal(await findExecutable([dir, process.execPath]), process.execPath);
});

test('packaged Vela ignores a working-directory npm shim', async t => {
  const root = await temporaryDir(t);
  const shim = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'vela.cmd' : 'vela');
  await mkdir(path.dirname(shim), { recursive: true });
  await writeFile(shim, '', { mode: 0o755 });
  await build({
    entryPoints: [path.resolve(import.meta.dirname, '../../server/providers/opendesign.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: path.join(root, 'server', 'provider.mjs'),
  });
  const output = execFileSync(process.execPath, ['--input-type=module', '-e',
    "import { resolveVelaBinary } from './server/provider.mjs'; console.log(await resolveVelaBinary());"],
  { cwd: root, env: { HOME: root, PATH: '' }, encoding: 'utf8' });
  assert.equal(output.trim(), 'null');
});

test('invalid dimensions or frame rate fail before encoder probing', async () => {
  for (const options of [[NaN, 720, 24], [1280, -1, 24], [1280, 720, 0], [1280, 720, Infinity]]) {
    await assert.rejects(videoEncoderArgs('unused', ...options), /positive integer/);
  }
});

test('probes once per binary, bounds OpenH264 bitrate and retries failed probes',
  { skip: process.platform === 'win32' }, async t => {
    const root = await temporaryDir(t);
    const first = path.join(root, 'ffmpeg');
    const second = path.join(root, 'other');
    const probe = bin => videoEncoderArgs(bin, 3840, 2160, 60);
    const fixture = (bin, encoder) => writeFile(bin,
      '#!/bin/sh\necho probe >> "$0.log"\necho ' + encoder + '\n', { mode: 0o755 });
    await fixture(first, 'libopenh264');
    const [args] = await Promise.all([probe(first), probe(first)]);
    assert.deepEqual(args, ['-c:v', 'libopenh264', '-b:v', '50000000']);
    assert.equal((await videoEncoderArgs(first, 160, 90, 24)).at(-1), '500000');
    assert.equal(await readFile(first + '.log', 'utf8'), 'probe\n');
    await assert.rejects(probe(second), /FFmpeg failed:/);
    await fixture(second, 'libx264');
    assert.equal((await probe(second))[1], 'libx264');
  });
