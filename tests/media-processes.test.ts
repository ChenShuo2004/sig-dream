import assert from 'node:assert/strict';
import { once } from 'node:events';
import childProcess, { ChildProcess, spawn } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ChildProcessRegistry, runCommand, spawnManaged, stopChild } from '../server/child-processes.ts';
import { killSidecarTree, watchSidecarGroups } from '../desktop/src/sidecar-process.ts';

// The grandchild inherits stdout and ignores TERM. A close event on the
// pipe therefore requires both processes to have stopped.
const grandchild = "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)";
const wrapper = `
  const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], {stdio: 'inherit'});
  setInterval(() => {}, 1000);
`;

test('shutdown stops a managed process tree without stopping another registry', { timeout: 10000 }, async t => {
  const first = new ChildProcessRegistry();
  const second = new ChildProcessRegistry();
  const start = () => spawnManaged(process.execPath, ['-e', wrapper], { windowsHide: true });
  const a = first.run(start);
  const b = second.run(start);
  t.after(() => Promise.all([first.close(), second.close()]).then(() => {}));
  await Promise.all([once(a.stdout, 'data'), once(b.stdout, 'data')]);
  const closed = once(a, 'close');
  await first.close();
  await closed;
  assert.equal(b.exitCode, null);
  assert.equal(b.signalCode, null);
  await stopChild(b);
});

test('command cancellation waits for process closure and preserves the abort reason', { timeout: 10000 }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-process-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const controller = new AbortController();
  t.after(() => controller.abort());
  const code = "process.on('SIGTERM', () => {}); require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)";
  const command = runCommand(process.execPath, ['-e', code], { signal: controller.signal, cwd: dir });
  const rejected = assert.rejects(command, /cancel test/);
  let pid: number;
  while (!(pid = Number(await readFile(path.join(dir, 'pid'), 'utf8').catch(() => '')))) {
    await delay(20, undefined, { signal: t.signal });
  }
  controller.abort(new Error('cancel test'));
  await rejected;
  assert.throws(() => process.kill(pid, 0));
  await assert.rejects(runCommand(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout: 100 }), /timed out/);
});

test('desktop forced shutdown reaps independently grouped tools', { timeout: 10000 }, async t => {
  const sidecar = spawn(process.execPath, ['-e', `
    const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}],
      { stdio: 'inherit', detached: process.platform !== 'win32', windowsHide: true });
    process.send({type:'opentv:process-group', pid:child.pid, active:true});
    setInterval(() => {}, 1000);
  `], { detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  watchSidecarGroups(sidecar);
  t.after(() => { if (sidecar.exitCode === null && sidecar.signalCode === null) killSidecarTree(sidecar); });
  await Promise.all([once(sidecar, 'message'), once(sidecar.stdout!, 'data')]);
  const closed = once(sidecar, 'close');
  killSidecarTree(sidecar);
  await closed;
});

test('Windows shutdown starts all tree kills concurrently and falls back only for live children', async t => {
  t.mock.property(process, 'platform', 'win32');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const callbacks: Array<(error: Error | null) => void> = [];
  const sync = t.mock.method(childProcess, 'execFileSync', () => { throw new Error('Unexpected sync command'); });
  const asyncKill = t.mock.method(childProcess, 'execFile', (
    file: string, args: string[], options: { windowsHide: boolean; timeout: number }, done: (error: Error | null) => void,
  ) => {
    assert.equal(file, 'taskkill');
    assert.deepEqual(args, ['/pid', String(100 + callbacks.length), '/T', '/F']);
    assert.equal(options.windowsHide, true);
    assert.equal(options.timeout, 2000);
    callbacks.push(done);
  });
  syncBuiltinESMExports();
  t.after(() => { sync.mock.restore(); asyncKill.mock.restore(); syncBuiltinESMExports(); });
  const registry = new ChildProcessRegistry();
  const children = [100, 101, 102].map(pid => {
    const child = Object.assign(new ChildProcess(), { pid });
    const exit = () => {
      Object.assign(child, { exitCode: 0 });
      child.emit('exit', 0, null);
    };
    const kill = t.mock.method(child, 'kill', () => { exit(); return true; });
    registry.track(child);
    return { child, exit, kill };
  });
  const closing = registry.close();
  void stopChild(children[0].child);
  t.mock.timers.tick(400);
  assert.equal(sync.mock.callCount(), 0);
  assert.equal(callbacks.length, 3);
  callbacks[0](null);
  children[0].exit();
  callbacks[1](new Error('taskkill timed out'));
  children[2].exit();
  callbacks[2](new Error('already exited'));
  await closing;
  assert.deepEqual(children.map(c => c.kill.mock.callCount()), [0, 1, 0]);
});
