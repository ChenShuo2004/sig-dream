import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { checkLoopbackConnections, sampleMemory } from './startup.mjs';
import { mediaEnv } from './lifecycle.mjs';
import { seedProject, verifyProject } from './install.mjs';
import { test, expect, candidate, missing } from './fixture.mjs';

async function checkExport(origin, project, health, home) {
  const clip = path.join(home, 'sample.mp4');
  const audio = path.join(home, 'sample.wav');
  const options = { env: mediaEnv(home), encoding: 'utf8', timeout: 30000 };
  const generate = (...args) => execFileSync(health.ffmpegPath,
    ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', ...args], options);
  generate('color=s=320x180:d=0.5:r=24', '-c:v', 'mpeg4', clip);
  generate('sine=duration=1', audio);
  const response = await fetch(`${origin}/api/projects/${project.id}/canvases/${project.activeCanvasId}/stitch?wait=1`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clipPaths: [clip, clip], audioPaths: [audio, audio],
      subtitles: [{ startSec: 0, endSec: 0.8, text: 'Smoke' }],
    }),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json();
  assert.equal(result.job?.status, 'completed', result.error);
  const output = path.join(project.rootDir, result.asset.relativePath);
  const probe = execFileSync(health.ffprobePath, [
    '-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'json', output,
  ], options);
  assert.deepEqual(JSON.parse(probe).streams.map(s => s.codec_name), ['h264', 'aac', 'mov_text']);
}

test('installed sidecar, MCP, media, saved project and clean restart', async ({ desktop }) => {
  const first = await desktop.start({ measure: 'create' });
  const { origin, page, health, ui, runtime, stop } = first;
  await checkLoopbackConnections(page);
  const isolated = candidate || process.env.OPENTV_UPDATE_CHANNEL === 'test';
  // Packaged clients expose only Chromium CDP. Check the manifest written by
  // this launch. OS folder APIs can resolve the disposable user's native home.
  const roots = process.platform === 'win32' ? [desktop.env.APPDATA, process.env.APPDATA]
    : process.platform === 'darwin' ? [desktop.home, homedir()].map(home => path.join(home, 'Library/Application Support'))
    : [desktop.env.XDG_CONFIG_HOME];
  const profile = roots.filter(Boolean).map(root => path.join(root, isolated ? 'OpenTV Test' : 'OpenTV'))
    .find(dir => existsSync(path.join(dir, 'layout.json')));
  assert.ok(profile, 'Missing storage manifest in the expected profile');
  const layout = JSON.parse(readFileSync(path.join(profile, 'layout.json'), 'utf8'));
  expect(layout).toMatchObject({ formatVersion: 1, profile, runtime: desktop.env.OPENTV_RUNTIME_PATH });
  if (process.platform === 'linux') {
    await sampleMemory(first, 'create-home');
    const proc = '/proc/' + runtime.pid;
    const [exe, script] = readFileSync(proc + '/cmdline', 'utf8').split('\0');
    expect(exe).toBe(desktop.executable);
    expect(script).toMatch(/\/app-server\/server\/index.mjs$/);
    expect(readFileSync(proc + '/environ', 'utf8').split('\0')).toContain('PATH=');
  }
  if (!missing) {
    const resources = process.platform === 'darwin' ? '../Resources' : 'resources';
    for (const key of ['ffmpeg', 'ffprobe']) {
      expect(health[key + 'Path']).toBe(desktop.env[key.toUpperCase() + '_PATH'] ??
        path.join(path.dirname(desktop.executable), resources, 'app-server', 'media', key + (process.platform === 'win32' ? '.exe' : '')));
    }
  }
  await expect(ui('api-environment-badge')).toHaveCount(candidate ? 1 : 0);
  expect(await page.evaluate(() => typeof window.__OPENTV_DESKTOP__.switchApiEnvironment === 'function')).toBe(candidate);
  const check = await page.request.post(origin + '/api/mcp/check', { headers: { Origin: origin }, data: { mode: 'both' } });
  expect(await check.json()).toMatchObject({ http: { ok: true }, stdio: { ok: true } });
  await ui('home-import-menu').click();
  await ui('link-folder-btn').click();
  await expect(ui('link-folder-modal').locator('.otv-modal-body button').first()).toBeVisible();
  await page.goto(origin + '/settings/general');
  await expect(ui('settings-modal')).toBeVisible();
  await expect(ui('settings-api-environment')).toHaveCount(candidate ? 1 : 0);
  await page.goto(origin + '/settings/privacy');
  await expect(page.locator('body')).toContainText(missing ? /FFmpeg missing|缺少 FFmpeg/ : /FFmpeg Ready|FFmpeg 已就绪/);
  const seed = await seedProject(origin);
  const { project } = seed;
  if (!missing) await checkExport(origin, project, health, desktop.home);
  await stop();
  const next = await desktop.start({ measure: 'reopen' });
  if (process.platform === 'linux') await sampleMemory(next, 'reopen-home');
  await verifyProject(seed, desktop.config, next.origin);
  const opened = await next.page.request.get(next.origin + '/api/projects/' + project.id);
  expect(await opened.json()).toMatchObject({ project: { name: project.name }, activeCanvas: { id: project.activeCanvasId } });
  await next.page.goto(next.origin + '/projects/' + project.id + '/canvas/' + project.activeCanvasId);
  await expect(next.ui('canvas-sub-bar')).toBeVisible();
  await expect(next.page.locator('.react-flow')).toBeVisible();
  if (process.platform === 'linux') await sampleMemory(next, 'reopen-canvas');
  await next.stop();
  await verifyProject(seed, desktop.config);
});
