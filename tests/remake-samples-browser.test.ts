import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from '../server/index.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

test('remake shows both covers and keeps a sample selectable when only its cover fails', async context => {
  const executablePath = process.env.CHROME_PATH;
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  if (!executablePath || !existsSync(path.join(webDistDir, 'index.html'))) {
    return context.skip('Requires CHROME_PATH and a built web UI');
  }
  const home = await mkdtemp(path.join(os.tmpdir(), 'remake-covers-'));
  const fixture = manageOpenDesignFixture(context, home);
  fixture.setEnvironment({
    HOME: home, USERPROFILE: home, AMR_HOME: home, PATH: '/usr/bin:/bin', OPENTV_TELEMETRY: '0',
    OPENTV_VELA_BIN: path.join(home, 'no-vela'),
  });
  context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const studio = await createServer({
    port: 0, host: '127.0.0.1', webDistDir, enableWatcher: false, writeRuntimeState: false,
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'),
  });
  fixture.trackStudio(studio);
  const { url } = await studio.listen();
  const browser = await fixture.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.setCacheEnabled(false);
  await page.setRequestInterception(true);
  let failCover = false;
  page.on('request', request => {
    if (failCover && request.url().endsWith('/sample-cyber-changan/cover')) {
      return void request.respond({ status: 404 });
    }
    if (request.url().startsWith(url + '/') || request.url().startsWith('data:')) return void request.continue();
    void request.abort();
  });
  const openSamples = async () => {
    await page.goto(url + '/remake?lang=zh', { waitUntil: 'domcontentloaded' });
    await page.locator('::-p-aria(内置样片[role="tab"])').click();
    await page.waitForFunction(failed => {
      const cards = [...document.querySelectorAll('.adp-sample')];
      return cards.length === 2 && cards.every((card, index) =>
        failed && index === 1 ? card.querySelector('.adp-sample-thumb svg') : card.querySelector('img')?.complete);
    }, {}, failCover);
  };
  await openSamples();
  assert.deepEqual(await page.$$eval('.adp-sample img', images =>
    images.map(image => (image as HTMLImageElement).naturalWidth > 0)), [true, true]);
  failCover = true;
  await openSamples();
  assert.equal(await page.$$eval('.adp-sample img', images => images.length), 1);
  await page.click('.adp-sample:last-child');
  assert.ok(await page.$('.adp-sample:last-child[aria-pressed="true"] .adp-sample-thumb svg'));
  assert.ok(await page.$('[data-testid="adapt-analyze-btn"]:enabled'));
});
