import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createGithubReleaseUpdater,
  parseSha256Sums,
  selectReleaseAsset,
} from '../src/githubUpdates.ts';

test('selectReleaseAsset picks platform-native auto-install package', () => {
  const assets = [
    { name: 'sig-dream-0.4.1-mac-arm64.dmg', browser_download_url: 'https://example.com/a.dmg' },
    { name: 'sig-dream-0.4.1-mac-arm64.zip', browser_download_url: 'https://example.com/a.zip' },
    { name: 'sig-dream-0.4.1-mac-x64.zip', browser_download_url: 'https://example.com/x.zip' },
    { name: 'sig-dream-0.4.1-win-x64-setup.exe', browser_download_url: 'https://example.com/w.exe' },
  ];
  assert.equal(selectReleaseAsset(assets, 'darwin', 'arm64')?.asset.name, 'sig-dream-0.4.1-mac-arm64.zip');
  assert.equal(selectReleaseAsset(assets, 'darwin', 'arm64')?.canAutoInstall, true);
  assert.equal(selectReleaseAsset(assets, 'darwin', 'x64')?.asset.name, 'sig-dream-0.4.1-mac-x64.zip');
  assert.equal(selectReleaseAsset(assets, 'win32', 'x64')?.asset.name, 'sig-dream-0.4.1-win-x64-setup.exe');
});

test('parseSha256Sums parses standard sha256sum output', () => {
  const digest = 'a'.repeat(64);
  const map = parseSha256Sums(`${digest}  sig-dream-0.4.1-mac-arm64.zip\n`);
  assert.equal(map.get('sig-dream-0.4.1-mac-arm64.zip'), digest);
});

test('GitHub Release updater detects newer release and rejects tampered SHA-256', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'sig-dream-upd-test-'));
  t.after(() => rm(tempDir, { recursive: true, force: true }));

  const payload = Buffer.from('fake-installer-binary');
  const goodHash = createHash('sha256').update(payload).digest('hex');
  const badHash = '0'.repeat(64);
  let activeHash = goodHash;

  const states = [];
  const updater = createGithubReleaseUpdater({
    repo: 'ChenShuo2004/sig-dream',
    currentVersion: '0.4.0',
    packaged: true,
    platform: 'win32',
    arch: 'x64',
    tempDir,
    onStateChange: (s) => states.push(s.status),
    stopBeforeInstall: async () => {},
    quitApp: () => {},
    openPath: async () => '',
    openExternal: async () => {},
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes('/releases/latest')) {
        return new Response(JSON.stringify({
          tag_name: 'v0.4.1',
          name: 'sig-dream v0.4.1',
          body: '修复洋葱创作/漫小白/LibTV',
          html_url: 'https://github.com/ChenShuo2004/sig-dream/releases/tag/v0.4.1',
          assets: [
            {
              name: 'sig-dream-0.4.1-win-x64-setup.exe',
              browser_download_url: 'https://github.com/ChenShuo2004/sig-dream/releases/download/v0.4.1/sig-dream-0.4.1-win-x64-setup.exe',
              size: payload.length,
            },
            {
              name: 'SHA256SUMS.txt',
              browser_download_url: 'https://github.com/ChenShuo2004/sig-dream/releases/download/v0.4.1/SHA256SUMS.txt',
            },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.endsWith('SHA256SUMS.txt')) {
        return new Response(`${activeHash}  sig-dream-0.4.1-win-x64-setup.exe\n`, { status: 200 });
      }
      return new Response(payload, { status: 200, headers: { 'Content-Length': String(payload.length) } });
    },
  });

  const checked = await updater.check();
  assert.equal(checked.status, 'available');
  assert.equal(checked.latestVersion, '0.4.1');
  assert.equal(checked.canAutoInstall, true);

  const okDl = await updater.download();
  assert.equal(okDl.status, 'ready');
  assert.equal(okDl.downloadPercent, 100);

  activeHash = badHash;
  const badDl = await updater.download();
  assert.equal(badDl.status, 'error');
  assert.match(badDl.error || '', /SHA-256/);
});

test('GitHub Release updater falls back to web release page on API 403 rate limit', async () => {
  const updater = createGithubReleaseUpdater({
    repo: 'ChenShuo2004/sig-dream',
    currentVersion: '0.3.5',
    packaged: true,
    platform: 'darwin',
    arch: 'arm64',
    onStateChange: () => {},
    stopBeforeInstall: async () => {},
    quitApp: () => {},
    openPath: async () => '',
    openExternal: async () => {},
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.github.com/')) {
        return new Response('rate limit exceeded', { status: 403 });
      }
      if (url === 'https://github.com/ChenShuo2004/sig-dream/releases/latest') {
        const res = new Response('<html></html>', { status: 200 });
        Object.defineProperty(res, 'url', {
          value: 'https://github.com/ChenShuo2004/sig-dream/releases/tag/v0.4.1',
        });
        return res;
      }
      if (url.includes('/releases/expanded_assets/v0.4.1')) {
        return new Response(
          '<a href="/ChenShuo2004/sig-dream/releases/download/v0.4.1/sig-dream-0.4.1-mac-arm64.zip">zip</a>' +
          '<a href="/ChenShuo2004/sig-dream/releases/download/v0.4.1/SHA256SUMS.txt">sums</a>',
          { status: 200 },
        );
      }
      return new Response('', { status: 404 });
    },
  });

  const checked = await updater.check();
  assert.equal(checked.status, 'available');
  assert.equal(checked.latestVersion, '0.4.1');
  assert.equal(checked.assetName, 'sig-dream-0.4.1-mac-arm64.zip');
  assert.equal(checked.canAutoInstall, true);
});
