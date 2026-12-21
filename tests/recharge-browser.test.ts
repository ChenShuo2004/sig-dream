import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { buildFallbackPricingConfig } from '../shared/prism-pricing.ts';
import { createServer } from '../server/index.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

// Verify the default Pricing build opens one AMR intent through the real sidecar.
test('Pricing sends one AMR intent through the real sidecar and refreshes the wallet on return', async t => {
  const executablePath = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(file => file && existsSync(file));
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  if (!executablePath || !existsSync(path.join(webDistDir, 'index.html'))) {
    return t.skip('Requires Chrome and npm run build');
  }
  const home = await mkdtemp(path.join(os.tmpdir(), 'tv-pricing-'));
  const fixture = manageOpenDesignFixture(t, home);
  fixture.setEnvironment({
    HOME: home, USERPROFILE: home, AMR_HOME: home, LOCALAPPDATA: home, XDG_DATA_HOME: home,
    PATH: '/usr/bin:/bin', OPENTV_VELA_BIN: path.join(home, 'no-vela'), OPENTV_TELEMETRY: '0',
  });
  const profile = { controlKey: 'mock-key', user: { id: 'owner', name: 'Test User' } };
  await writeFile(path.join(home, 'config.json'), JSON.stringify({ profiles: { prod: profile } }));
  const workspace = { workspaceId: 'A', activeWorkspaceId: 'A', workspaceName: 'Studio A', lifecycleState: 'active', permissions: { canManageBilling: true },
    workspaceMemberId: 'owner', role: 'owner', workspaceType: 'personal', isDefault: true };
  const targets: string[] = [];
  let failIntent = false;
  let balanceUsd = '0';
  const nativeFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: string | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.hostname === '127.0.0.1') return nativeFetch(req);
    if (url.hostname !== 'amr-api.open-design.ai') return new Response(null, { status: 404 });
    if (url.pathname === '/api/v1/workspaces') return Response.json({ items: [workspace] });
    if (url.pathname.endsWith('/current')) return Response.json(workspace);
    if (url.pathname.endsWith('/billing/snapshot')) return Response.json({
      ...workspace, firstRechargeMaxUsd: 3000, wallet: { balanceUsd: '90' }, apiWallet: { enabled: true, balanceUsd }, plan: { tier: 'free' }, permissions: { canRecharge: true },
    });
    if (url.pathname.endsWith('/auth/intents')) {
      targets.push((await req.json()).target);
      if (failIntent) return new Response(null, { status: 503 });
      return Response.json({ intentId: 'test-intent' });
    }
    return new Response(null, { status: 404 });
  });
  const handle = await createServer({
    port: 0, host: '127.0.0.1', projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'tv.json'),
    templatesPath: path.join(home, 'templates.json'), webDistDir, enableWatcher: false, writeRuntimeState: false,
  });
  fixture.trackStudio(handle);
  const { url } = await handle.listen(0, '127.0.0.1');
  const browser = await fixture.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.setRequestInterception(true);
  let holdConfig = true;
  let releaseConfig!: () => void;
  const configReady = new Promise<void>(resolve => { releaseConfig = resolve; });
  page.on('request', req => {
    const target = new URL(req.url());
    if (holdConfig && target.origin === url && target.pathname === '/api/pricing/config') {
      if (target.searchParams.get('locale') !== 'en-US') return void req.abort();
      void configReady.then(() => req.respond({
        contentType: 'application/json',
        body: JSON.stringify({ ...buildFallbackPricingConfig(), minCustomUsd: 15, firstTopUpBonusPercent: 60, copyOverrides: { title: 'CMS English' } }),
      }));
      return;
    }
    if (req.url().startsWith(url) || req.url().startsWith('data:')) void req.continue();
    else void req.abort();
  });
  await page.evaluateOnNewDocument(() => {
    Object.assign(window, { __OPENTV_DESKTOP__: {
      platform: 'darwin',
      openExternal: async (link: string) => {
        document.documentElement.dataset.opened = link;
        return { ok: true };
      },
    } });
  });
  await page.goto(url + '/pricing?lang=en', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tv-packs .tv-pay:not(:disabled)');
  const fieldValue = () => page.$eval('#tv-amount', input => (input as HTMLInputElement).value);
  assert.equal(await fieldValue(), '10');
  releaseConfig();
  await page.waitForFunction(() => document.querySelector('.tv-title h1')?.textContent === 'CMS English');
  assert.equal(await fieldValue(), '15');
  assert.match(await page.$eval('.tv-pricing > p', el => el.textContent ?? ''), /Get 60% extra/);
  assert.match(await page.$eval('.tv-packs .tv-bonus', el => el.textContent ?? ''), /\+\$12 /);
  await page.focus('#tv-amount');
  await page.keyboard.press('Backspace');
  await page.type('#tv-amount', '2');
  assert.equal(await fieldValue(), '12');
  assert.match(await page.$eval('#tv-min', el => el.textContent ?? ''), /minimum \$15/);
  assert.ok(await page.$('.tv-custom .tv-pay:disabled'));
  await page.click('[data-testid="sidebar-user-btn"]');
  await page.click('[data-testid="locale-zh-btn"]');
  await page.waitForFunction(() => document.querySelector('.tv-title h1')?.textContent === '充值余额');
  assert.equal(await fieldValue(), '12');
  await page.keyboard.press('Escape');
  holdConfig = false;
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('.tv-packs .tv-pay')!;
    button.click();
    button.click();
  });
  await page.waitForFunction(() => document.documentElement.dataset.opened);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.opened),
    'https://open-design.ai/cloud/login?intentId=test-intent');
  assert.deepEqual(targets, ['/api-keys?workspaceId=A&billing=recharge&rechargeAmount=20']);
  balanceUsd = '30';
  const otherTab = await browser.newPage();
  await otherTab.bringToFront();
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent?.includes('$30'));
  workspace.activeWorkspaceId = 'B';
  await page.click('.tv-wallet button');
  await page.waitForSelector('.tv-packs .tv-pay:disabled');
  assert.equal(targets.length, 1);

  workspace.activeWorkspaceId = 'A';
  const web = await browser.newPage();
  web.setDefaultTimeout(8000);
  await web.setRequestInterception(true);
  web.on('request', req => {
    if (req.url().startsWith(url) || req.url().startsWith('data:')) void req.continue();
    else void req.abort();
  });
  await web.goto(url + '/pricing?lang=en');
  const pay = '.tv-packs .tv-pay:not(:disabled)';
  async function clickWithPopup(blocked: boolean) {
    await web.waitForSelector(pay);
    return web.evaluate((selector, blocked) => {
      const log = document.documentElement.dataset;
      delete log.popup;
      window.open = (href, target) => {
        log.popup = String(href) + target;
        if (blocked) return null;
        return {
          document: document.implementation.createHTMLDocument(),
          location: { href, replace(link: string) { log.popup = link; } },
          close() { log.popup = 'closed'; },
        } as unknown as Window;
      };
      document.querySelector<HTMLButtonElement>(selector)!.click();
      return log.popup;
    }, pay, blocked);
  }
  assert.equal(await clickWithPopup(true), 'about:blank_blank');
  assert.equal(targets.length, 1);
  failIntent = true;
  assert.equal(await clickWithPopup(false), 'about:blank_blank');
  await web.waitForFunction(() => document.documentElement.dataset.popup === 'closed');
  assert.equal(targets.length, 2);
  failIntent = false;
  assert.equal(await clickWithPopup(false), 'about:blank_blank');
  await web.waitForFunction(() => document.documentElement.dataset.popup ===
    'https://open-design.ai/cloud/login?intentId=test-intent');
  assert.equal(targets.length, 3);

  const { project, canvas } = await handle.store.createProject({ name: 'Host pricing' });
  const canvasPath = `/projects/${project.id}/canvas/${canvas.id}`;
  await web.setViewport({ width: 1600, height: 900 });
  await web.goto(url + canvasPath);
  await web.locator('[data-testid="global-account-menu"] [data-testid="open-pricing-btn"]').click();
  await web.waitForSelector(pay);
  assert.equal(new URL(web.url()).pathname, '/pricing');
  assert.equal(targets.length, 3);

  await web.goto(url + canvasPath + '?hostChrome=1');
  await web.waitForSelector('[data-testid="canvas-sub-bar"]', { visible: true });
  assert.equal(await web.$('[data-testid="open-pricing-btn"]'), null);
  assert.equal(await web.$('.tv-balance'), null);
  assert.equal(new URL(web.url()).pathname, canvasPath);

  await page.bringToFront();
  await page.reload();
  await page.waitForSelector(pay);
  const packs = [20, 40, 100, 200, 400];
  assert.deepEqual(await page.$$eval('.tv-packs article h2', headings => headings.map(h => h.textContent)),
    packs.map(amount => '$' + amount));
  const submissions: unknown[] = [];
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/billing/recharge') submissions.push(JSON.parse(req.postData()!));
  });
  async function checkSelection(selector: string, amount: number) {
    const before = targets.length;
    await page.evaluate(() => { delete document.documentElement.dataset.opened; });
    await page.click(selector);
    await page.waitForFunction(() => document.documentElement.dataset.opened ===
      'https://open-design.ai/cloud/login?intentId=test-intent');
    assert.deepEqual(submissions.splice(0), [{ workspaceId: 'A', amountUsd: amount }]);
    assert.deepEqual(targets.slice(before), ['/api-keys?workspaceId=A&billing=recharge&rechargeAmount=' + amount]);
  }
  async function enterAmount(value: string) {
    await page.$eval('#tv-amount', input => (input as HTMLInputElement).select());
    if (value) await page.type('#tv-amount', value);
    else await page.keyboard.press('Backspace');
  }
  const beforeInvalid = targets.length;
  for (const value of ['', '9', '-10', '10.5', '1e3', '1000x', '90071992547410']) {
    await enterAmount(value);
    assert.equal(await page.$eval('#tv-amount', input => input.getAttribute('aria-invalid')), String(!!value), value);
    assert.ok(await page.$('.tv-custom .tv-pay:disabled'), value);
    assert.ok(await page.$('.tv-sales[data-large="false"]'), value);
    await page.keyboard.press('Enter');
    await page.$eval('form.tv-custom', form => (form as HTMLFormElement).requestSubmit());
  }
  const salesBackground = () => page.$eval('.tv-sales', el => getComputedStyle(el).backgroundColor);
  await enterAmount('999');
  const normal = await salesBackground();
  await enterAmount('1000');
  assert.ok(await page.$('.tv-sales[data-large="true"]'));
  assert.notEqual(await salesBackground(), normal);
  await enterAmount('999');
  assert.ok(await page.$('.tv-sales[data-large="false"]'));
  assert.equal(await salesBackground(), normal);
  assert.ok(await page.$('.tv-custom .tv-pay:not(:disabled)'));
  assert.deepEqual(submissions, []);
  assert.equal(targets.length, beforeInvalid);
  for (const amount of [10, 123, 999, 1000, 3000]) {
    await enterAmount(String(amount));
    await checkSelection('.tv-custom .tv-pay', amount);
  }
  // Keep the custom amount populated to catch a preset accidentally submitting it.
  for (const [index, amount] of packs.entries()) {
    await checkSelection(`.tv-packs article:nth-child(${index + 1}) .tv-pay`, amount);
  }
});
