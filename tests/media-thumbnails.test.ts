import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { launchBrowser } from './helpers/browser.ts';
import { VALID_MP4_BUFFER } from './fixtures/media.ts';
import { thumbnailServer } from './fixtures/thumbnail-server.ts';

test('a large gallery and canvas allocate players only on demand and cull offscreen nodes', async t => {
  const executablePath = process.env.CHROME_PATH;
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires npm run build and CHROME_PATH');
  const { store, project, canvas, listen } = await thumbnailServer(t);
  const assets = await Promise.all(Array.from({ length: 30 }, async (_, i) => {
    const relativePath = 'assets/videos/shot-' + i + '.mp4';
    const file = path.join(project.rootDir, relativePath);
    if (i === 14) {
      // Exercise playback with a multi-frame clip. The other cards only need posters.
      await copyFile('examples/comic-drama-cyber-changan/assets/videos/changan-vid-1-1-246b88.mp4', file);
    } else {
      await writeFile(file, VALID_MP4_BUFFER);
    }
    return { id: 'a' + i, name: 'Shot ' + i, relativePath, createdAt: '', kind: 'video' as const };
  }));
  await store.updateCanvas(project.id, canvas.id, {
    nodes: assets.map((asset, i) => ({
      id: 'n' + i, type: 'video', position: { x: (i % 6) * 480, y: Math.floor(i / 6) * 440 },
      data: { nodeType: 'video', status: 'completed', label: asset.name, outputAssets: [asset] },
    })),
  });
  const { url } = await listen(0, '127.0.0.1');
  const browser = await launchBrowser(t, { executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(12_000);
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto(url + '/assets');
  await page.waitForSelector('.otv-asset-preview img');
  assert.equal(await page.$$eval('.otv-asset-card', items => items.length), 24);
  assert.equal(await page.$('video'), null);
  await page.click('[data-testid="assets-view"] [aria-live="polite"] + button');
  await page.waitForFunction(() => document.querySelectorAll('.otv-asset-card').length === 6);
  await page.click('.otv-asset-preview');
  await page.waitForSelector('[role="dialog"] video');
  await page.keyboard.press('Escape');
  await page.waitForSelector('video', { hidden: true });

  await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
  // Wait for the initial fit. During measurement all nodes mount briefly at 100%.
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.react-flow__viewport');
    return viewport && new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a < 0.5
      && document.querySelectorAll('.otv-video-stage img').length === 30;
  });
  assert.equal(await page.$('.otv-video-stage video'), null);
  await page.keyboard.down('Control');
  await page.keyboard.press('1');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => {
    const count = document.querySelectorAll('.react-flow__node').length;
    const viewport = document.querySelector('.react-flow__viewport');
    return viewport && new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a === 1
      && count > 0 && count < 30;
  });
  // A node visible halfway through the zoom can be culled before playback starts.
  const stage = '[data-id="n14"] .otv-original-preview:not([inert]) .otv-video-stage';
  await page.waitForSelector(stage + ' img', { visible: true });
  await page.hover(stage);
  await page.locator(stage + ' .otv-video-hud-btn').click();
  await page.waitForSelector(stage + ' video');
  await page.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>('.otv-video-stage video');
    return video && !video.paused && video.readyState >= 2;
  });
  assert.equal(await page.$$eval('video', items => items.length), 1);
  await page.$eval('.otv-video-stage video', video => (video as HTMLVideoElement).pause());
  await page.waitForFunction(() => !document.querySelector('.otv-video-stage video'), { timeout: 20_000 });
});
