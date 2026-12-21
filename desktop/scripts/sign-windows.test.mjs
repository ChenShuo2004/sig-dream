import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Arch, Packager, WinPackager } from 'electron-builder';
import { getAppUpdatePublishConfiguration } from 'app-builder-lib/out/publish/PublishManager.js';
import { serializeToYaml } from 'builder-util';
import { verifyWindowsPublisher } from './verify-windows-publisher.mjs';
import { windowsSigning } from './sign-windows.mjs';

function settings() {
  return {
    CERTUM_EMAIL: 'mock-account', CERTUM_OTP: 'mock-credential',
    SSIGN_PATH: resolve('mock-ssign'), SIGNTOOL_PATH: resolve('mock-verifier'),
    RUNNER_ENVIRONMENT: 'github-hosted', RUNNER_OS: 'Windows', RUNNER_TEMP: tmpdir(),
    SSIGN_SESSION: 'opentv-signing-' + 'a'.repeat(32),
  };
}

test('signed packaging requires credentials, a dedicated cache and both tools', () => {
  for (const key of Object.keys(settings())) {
    assert.throws(() => windowsSigning({ ...settings(), [key]: '' }), /windows-signing|signing tools|GitHub-hosted/);
  }
  assert.throws(() => windowsSigning({ ...settings(), CERTUM_TOKEN: 'conflict' }), /CERTUM_TOKEN/);
  assert.throws(() => windowsSigning({ ...settings(), RUNNER_ENVIRONMENT: 'self-hosted' }), /GitHub-hosted/);
  assert.throws(() => windowsSigning({ ...settings(), SSIGN_SESSION: '../release' }), /private session/);
});

test('the signed config extends the desktop config and passes credentials only to ssign', async () => {
  const env = settings();
  const session = join(env.RUNNER_TEMP, env.SSIGN_SESSION);
  const calls = [];
  const { config } = windowsSigning(env, (tool, args, options) => {
    calls.push({ tool, args, options });
    return { status: 0 };
  });
  assert.ok(!env.CERTUM_EMAIL && !env.CERTUM_OTP && !env.SSIGN_SESSION && !env.XDG_RUNTIME_DIR);
  const packager = new Packager({ projectDir: resolve(import.meta.dirname, '..'), config });
  await packager.validateConfig();
  assert.equal(packager.config.afterPack, 'scripts/smoke-sidecar.cjs');
  assert.equal(packager.config.forceCodeSigning, true);
  assert.ok(packager.config.win.signExts.includes('.dll'));
  const win = new WinPackager(packager);
  const update = await getAppUpdatePublishConfiguration(win, null, Arch.x64, false);
  assert.deepEqual(update.publisherName, ['上海智启心源人工智能科技有限公司']);
  verifyWindowsPublisher(serializeToYaml(update), win.appInfo.companyName);
  const { sign, signingHashAlgorithms } = packager.config.win.signtoolOptions;
  assert.deepEqual(signingHashAlgorithms, ['sha256']);
  const files = ['win-unpacked/OpenTV.exe', 'win-unpacked/resources/app-server/media/ffmpeg.exe',
    'win-unpacked/resources/app-server/media/ffprobe.exe', 'win-unpacked/resources/app-server/connector/vela.exe',
    'OpenTV-setup.__uninstaller.exe', 'OpenTV-setup.exe'];
  for (const file of files) {
    const path = resolve('release', file);
    sign({ path, hash: 'sha256' });
    const { tool, args, options } = calls.at(-1);
    assert.equal(tool, env.SSIGN_PATH);
    assert.deepEqual(args, ['--timestamp-url', 'http://time.certum.pl', '--name', win.appInfo.productName, path]);
    assert.ok(options.env.CERTUM_EMAIL && options.env.CERTUM_OTP);
    assert.equal(options.env.XDG_RUNTIME_DIR, session);
    assert.equal(options.stdio, 'ignore');
  }
  assert.equal(calls.length, files.length);
});

test('trusted vendor files are preserved, unsigned DLLs are signed and failures are sanitized', t => {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-sign-'));
  const cwd = process.cwd();
  t.after(() => { process.chdir(cwd); rmSync(dir, { recursive: true, force: true }); });
  process.chdir(dir);
  const env = settings();
  const calls = [];
  const { config, vendors } = windowsSigning(env, (tool, args) => {
    calls.push(tool);
    if (tool === env.SIGNTOOL_PATH) return { status: args.at(-1).endsWith('dxil.dll') ? 0 : 1 };
    return { status: 1, stderr: 'private response' };
  });
  const { sign } = config.win.signtoolOptions;
  const path = resolve('release/win-unpacked/dxil.dll');
  mkdirSync(resolve('release/win-unpacked'), { recursive: true });
  writeFileSync(path, 'vendor');
  sign({ path, hash: 'sha256' });
  assert.equal(vendors['dxil.dll'], createHash('sha256').update('vendor').digest('hex'));
  assert.deepEqual(calls, [env.SIGNTOOL_PATH]);
  assert.throws(() => sign({ path: resolve('release/win-unpacked/ffmpeg.dll'), hash: 'sha256' }),
    e => e.message.includes('ssign exit 1') && !e.message.includes('private response'));
  assert.deepEqual(calls, [env.SIGNTOOL_PATH, env.SIGNTOOL_PATH, env.SSIGN_PATH]);
});

test('installer verification rejects missing, empty, different or extra update publishers', () => {
  const signer = '上海智启心源人工智能科技有限公司';
  for (const publisherName of [undefined, null, '', [], [''], ['Other'], [signer, 'Other']]) {
    assert.throws(() => verifyWindowsPublisher(serializeToYaml({ publisherName }), signer), /publisherName/);
  }
  assert.throws(() => verifyWindowsPublisher(serializeToYaml({ publisherName: [''] }), ''), /signer name/);
});
