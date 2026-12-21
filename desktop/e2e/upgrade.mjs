import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { launchPackaged } from './launch.mjs';
import { _electron } from 'playwright';
import { serveUpdate, versionParts } from './feed.mjs';
import { alive } from './fixture.mjs';
import { checkMacUser, json, readRuntime, until } from './lifecycle.mjs';
import { desktop, installation, reports, seedProject, verifyProject, win } from './install.mjs';

const [baseline, candidateDir, mode = 'restart'] = process.argv.slice(2);
assert.ok(['restart', 'quit'].includes(mode));
const previous = /^OpenDesign-TV-(\d+\.\d+\.\d+)-/.exec(basename(baseline))?.[1];
versionParts(previous);
assert.equal((await readFile(join(candidateDir, 'candidate-api-env.txt'), 'utf8')).trim(), 'prod');
if (process.platform === 'darwin') checkMacUser(homedir());
const target = await installation(resolve(baseline), process.argv.includes('--legacy'));
const { root, executable, work, windows } = target;
const state = join(homedir(), '.opentv');
const config = join(state, 'config.json');
const runtime = join(state, 'runtime.json');
const projects = join(homedir(), 'OpenTVProjects');
for (const path of [state, projects]) assert.ok(!existsSync(path), 'Restore the clean OS user snapshot first');
const feed = await serveUpdate(candidateDir, previous, { oldDirectory: dirname(baseline) });
const env = { ...process.env, OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off', OPENTV_SKILLS_SOURCE: 'repository' };
for (const key of ['OPENTV_HOME', 'OPENTV_CONFIG_PATH', 'OPENTV_RUNTIME_PATH', 'OPENTV_PROJECTS_DIR']) delete env[key];
const options = {
  executablePath: executable, env, timeout: 60_000,
  args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--noerrdialogs'],
};

function windowAction(action, pid) {
  if (win) return windows(action, pid);
  const parent = execFileSync('ps', ['-p', String(pid), '-o', 'ppid='], { encoding: 'utf8' }).trim();
  execFileSync('swift', [join(desktop, 'e2e/window.swift'), parent, executable, action], { timeout: 30_000 });
}

function installedVersion() {
  if (win) return execFileSync('pwsh', ['-NoProfile', '-Command',
    '(Get-Item -LiteralPath $env:CHECK_EXE).VersionInfo.ProductVersion'],
  { env: { ...env, CHECK_EXE: executable }, encoding: 'utf8' }).trim();
  return execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(root, 'Contents/Info.plist')],
    { encoding: 'utf8' }).trim();
}

let app, seed, updated;
try {
  await target.install();
  assert.equal(installedVersion(), previous);
  await mkdir(state, { recursive: true });
  await writeFile(config, JSON.stringify({ settings: { telemetryEnabled: false, locale: 'en-US' } }), { flag: 'wx' });
  app = await _electron.launch(options);
  const page = await app.firstWindow({ timeout: 60_000 });
  await page.getByTestId('home-view').waitFor();
  const before = await readRuntime(runtime, new URL(page.url()).origin);
  assert.equal(before.projectsDir, projects);
  assert.equal(await page.evaluate(async () => (await window.__OPENTV_DESKTOP__.getAppInfo()).appVersion), previous);
  seed = await seedProject(before.origin);

  // Join/finish the DNS-blocked startup check before replacing the session
  // listener. Nothing in this harness is bundled with a distributed client.
  const dialogs = await app.evaluateHandle(({ dialog }, version) => {
    const calls = [];
    dialog.showMessageBox = async (...args) => {
      const opts = args.at(-1);
      calls.push(opts.message);
      const restart = opts.message.includes(version) && opts.buttons?.length === 2;
      return { response: restart && calls.filter(m => m === opts.message).length === 1 ? 1 : 0 };
    };
    return calls;
  }, feed.version);
  const check = () => page.evaluate(() => window.__OPENTV_DESKTOP__.checkForUpdates());
  await check();
  await app.evaluate(({ app }, base) => {
    const require = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
    const { autoUpdater } = require('electron-updater');
    autoUpdater.netSession.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !url.startsWith(base) }));
    autoUpdater.setFeedURL({ provider: 'generic', url: base, useMultipleRangeRequest: false });
  }, feed.url);
  feed.setOffline(true);
  await check();
  assert.match(await dialogs.evaluate(calls => calls.at(-1)), /could not check|检查更新失败/i);
  feed.setOffline(false);
  await check(); // choose Later after actual NSIS download / Squirrel staging
  const message = await dialogs.evaluate(calls => calls.at(-1));
  assert.ok(message.includes(feed.version), message);
  assert.ok(feed.stats.manifests && (feed.stats.ranges || feed.stats.full), 'Expected a real payload transfer');
  assert.equal(installedVersion(), previous);
  await verifyProject(seed, config, before.origin);
  let stagedInstaller;
  if (win && mode === 'quit') {
    stagedInstaller = await app.evaluate(({ app }) => {
      const require = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      return require('electron-updater').autoUpdater.installerPath;
    });
    assert.ok(stagedInstaller && existsSync(stagedInstaller), 'Missing staged NSIS update');
  }
  if (mode === 'restart') {
    await Promise.all([
      app.waitForEvent('close', { timeout: 90_000 }),
      page.evaluate(() => { void window.__OPENTV_DESKTOP__.checkForUpdates(); }),
    ]);
  } else {
    await app.close();
  }
  app = undefined;
  await until(() => assert.equal(installedVersion(), feed.version), 180_000);
  if (stagedInstaller) await until(() => windows('VerifyUpdate', undefined, stagedInstaller), 180_000);
  await until(() => assert.ok(!alive(before.pid)));
  if (mode === 'quit') {
    assert.ok(!existsSync(runtime), 'Unexpected relaunch after quit');
    app = await launchPackaged(options);
    const next = app.page;
    await next.getByTestId('home-view').waitFor();
    assert.equal(await next.evaluate(async () => (await window.__OPENTV_DESKTOP__.getAppInfo()).appVersion), feed.version);
  }
  // In restart mode there is deliberately no launch fallback. ShipIt and
  // Explorer do not preserve DevTools arguments or the parent environment.
  updated = await until(async () => {
    const current = await json(runtime);
    assert.equal(current.managedBy, 'desktop-sidecar');
    assert.equal(current.version, feed.version);
    assert.equal(current.origin, 'http://127.0.0.1:' + current.port);
    assert.equal(current.projectsDir, projects);
    assert.notEqual(current.pid, before.pid);
    windowAction('Window', current.pid);
    return current;
  });
  await verifyProject(seed, config, updated.origin);
  if (win) windows('Verify');
  const summary = { previous, version: feed.version, mode, ...feed.stats };
  await writeFile(join(reports, 'upgrade.json'), JSON.stringify(summary));
  console.log(summary);
} finally {
  feed.close();
  if (app) await app.close();
  else if (updated) windowAction('Close', updated.pid);
  if (updated) await until(() => assert.ok(!alive(updated.pid) && !existsSync(runtime)));
  if (existsSync(executable) && !existsSync(runtime)) {
    await target.remove();
    if (seed) await verifyProject(seed, config);
    await rm(work, { recursive: true, force: true });
  }
}
