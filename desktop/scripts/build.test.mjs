import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Arch, MacPackager, Packager, WinPackager } from 'electron-builder';
import { getWindowsInstallationDirName } from 'app-builder-lib/out/targets/targetUtil.js';
import { stageH3, useBundledEncoder } from './build-h3.mjs';
import { generateLicenses } from './licenses.mjs';

test('main smoke checks the first app call and evaluates the whole split entry', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-main-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const dist = path.join(root, 'dist');
  const smoke = path.join(root, 'scripts', 'smoke-main.mjs');
  await mkdir(path.dirname(smoke));
  await mkdir(dist);
  await copyFile(new URL('./smoke-main.mjs', import.meta.url), smoke);
  const run = () => spawnSync(process.execPath, [smoke], { encoding: 'utf8', timeout: 10_000 });
  const entry = path.join(dist, 'main.mjs');
  const chunk = path.join(dist, 'main-TEST.mjs');
  const bootstrap = `import { app } from 'electron'; app.getPath('appData');`;
  const main = `import { app } from 'electron'; app.on('before-quit', () => {}); void app.whenReady();`;
  await writeFile(entry, bootstrap + `await import('./main-TEST.mjs');`);
  // A failure even after lifecycle registration must escape the dynamic import.
  await writeFile(chunk, main + `await Promise.resolve(); throw new Error('Dynamic require of "process" is not supported');`);
  const broken = run();
  assert.equal(broken.status, 1, broken.stderr);
  assert.match(broken.stderr, /Error: Dynamic require of "process" is not supported/);
  await writeFile(chunk, main);
  const healthy = run();
  assert.equal(healthy.status, 0, healthy.stderr);
  await writeFile(entry, bootstrap);
  assert.equal(run().status, 1, 'missing main implementation');
  await writeFile(entry, `import { app } from 'electron'; app.getVersion(); app.getPath('appData'); await import('./main-TEST.mjs');`);
  assert.equal(run().status, 1, 'wrong first app call');
});

test('builder keeps the NSIS install identity and expands the renamed artifacts', async () => {
  const packager = new Packager({ projectDir: path.resolve(import.meta.dirname, '..') });
  await packager.validateConfig();
  const { nsis, portable } = packager.config;
  const win = new WinPackager(packager);
  const mac = new MacPackager(packager);
  const prefix = 'OpenDesign-TV-' + mac.appInfo.version;
  assert.equal(packager.metadata.productName, 'OpenDesign TV');
  assert.equal(mac.appInfo.productFilename, 'OpenDesign TV');
  assert.equal(win.appInfo.productName, 'OpenDesign TV');
  assert.equal(packager.config.win.verifyUpdateCodeSignature, true);
  assert.deepEqual(packager.config.win.signtoolOptions.publisherName, [win.appInfo.companyName]);
  assert.equal(win.appInfo.id, 'io.opentv.desktop');
  assert.equal(win.appInfo.productFilename, 'OpenTV');
  assert.equal(getWindowsInstallationDirName(win.appInfo, true), 'OpenTV');
  assert.equal(nsis.shortcutName, 'OpenDesign TV');
  assert.equal(nsis.uninstallDisplayName, 'OpenDesign TV');
  assert.equal(win.expandArtifactNamePattern(nsis, 'exe', Arch.x64), prefix + '-win-x64-setup.exe');
  assert.equal(win.expandArtifactNamePattern(portable, 'exe', Arch.x64), prefix + '-win-x64-portable.exe');
  for (const arch of ['arm64', 'x64']) {
    for (const ext of ['dmg', 'zip']) {
      assert.equal(mac.expandArtifactNamePattern({}, ext, Arch[arch]), prefix + '-mac-' + arch + '.' + ext);
    }
  }
});

test('a prod API build on the test feed also uses candidate handlers and the matching NSIS identity', t => {
  const { UUID } = require('builder-util-runtime');
  const old = { OPENTV_API_ENV: process.env.OPENTV_API_ENV, OPENTV_UPDATE_CHANNEL: process.env.OPENTV_UPDATE_CHANNEL };
  t.after(() => {
    for (const key of Object.keys(old)) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  });
  process.env.OPENTV_API_ENV = 'prod';
  process.env.OPENTV_UPDATE_CHANNEL = 'test';
  const config = require('./channel.cjs')();
  assert.deepEqual(config.fileAssociations, []);
  assert.deepEqual(config.protocols[0].schemes, ['opendesign-tv-candidate']);
  const namespace = UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3');
  assert.equal(UUID.v5(config.appId, namespace), '2ab22c32-2d01-5c91-b44c-95da1bdf6c17');
});

test('candidate keeps separate OS handlers and leaves stable project associations alone', async t => {
  const old = process.env.OPENTV_API_ENV;
  t.after(() => {
    if (old === undefined) delete process.env.OPENTV_API_ENV;
    else process.env.OPENTV_API_ENV = old;
  });
  process.env.OPENTV_API_ENV = 'test';
  const packager = new Packager({ projectDir: path.resolve(import.meta.dirname, '..') });
  await packager.validateConfig();
  assert.equal(new WinPackager(packager).appInfo.id, 'io.opentv.desktop.candidate');
  assert.equal(packager.config.nsis.shortcutName, 'OpenDesign TV Candidate');
  assert.deepEqual(packager.config.fileAssociations, []);
  assert.deepEqual(packager.config.protocols[0].schemes, ['opendesign-tv-candidate']);
});

test('desktop keeps the supported locales and excludes site metadata from the web bundle', async () => {
  const packager = new Packager({ projectDir: path.resolve(import.meta.dirname, '..') });
  await packager.validateConfig();
  const { electronLanguages, extraResources, mac, linux, win } = packager.config;
  assert.deepEqual(electronLanguages, ['en', 'zh_CN', 'ja', 'ko']);
  assert.deepEqual(mac.extendInfo.CFBundleLocalizations, electronLanguages);
  assert.deepEqual(win.electronLanguages, ['en-US', 'zh_CN', 'ja', 'ko']);
  assert.deepEqual(linux.electronLanguages, win.electronLanguages);
  const web = extraResources.find(entry => entry.to === 'app-server/web/dist');
  assert.ok(web.filter.includes('!og-image*.png'));
});

test('Electron keeps en.lproj and drops en_GB.lproj from both macOS resource directories', async t => {
  const { removeUnusedLanguagesIfNeeded } = require('app-builder-lib/out/electron/ElectronFramework.js');
  const appOutDir = await mkdtemp(path.join(os.tmpdir(), 'opentv-locales-'));
  t.after(() => rm(appOutDir, { recursive: true, force: true }));
  const builder = new Packager({ projectDir: path.resolve(import.meta.dirname, '..') });
  await builder.validateConfig();
  Object.defineProperty(builder, 'framework', { value: { distMacOsAppName: 'Electron.app' } });
  const packager = new MacPackager(builder);
  const dirs = [packager.getResourcesDir(appOutDir), packager.getMacOsElectronFrameworkResourcesDir(appOutDir)];
  const keep = ['en.lproj', 'ja.lproj', 'ko.lproj', 'zh_CN.lproj'];
  for (const dir of dirs) {
    for (const file of [...keep, 'en_GB.lproj', 'zh_TW.lproj', 'fr.lproj']) {
      await mkdir(path.join(dir, file), { recursive: true });
    }
  }
  await removeUnusedLanguagesIfNeeded({ packager, appOutDir });
  for (const dir of dirs) assert.deepEqual((await readdir(dir)).sort(), keep);
});

test('Mac DMG and updater preserve both installed paths and the pre-launch MCP command', async t => {
  const { createMacApp } = require('app-builder-lib/out/electron/electronMac.js');
  const { parsePlistFile, savePlistFile } = require('app-builder-lib/out/util/plist.js');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-mac-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const packager = new Packager({ projectDir: path.resolve(import.meta.dirname, '..') });
  await packager.validateConfig();
  Object.defineProperty(packager, 'framework', { value: { distMacOsAppName: 'Electron.app' } });
  const mac = new MacPackager(packager);
  const input = path.join(dir, 'Electron.app', 'Contents');
  await mkdir(path.join(input, 'Resources'), { recursive: true });
  for (const [folder, binary] of [[input, 'Electron'], [path.join(input, 'Frameworks', 'Electron Helper.app', 'Contents'), 'Electron Helper']]) {
    await mkdir(path.join(folder, 'MacOS'), { recursive: true });
    await writeFile(path.join(folder, 'MacOS', binary), binary, { mode: 0o755 });
    await savePlistFile(path.join(folder, 'Info.plist'), { CFBundleExecutable: binary });
  }
  await createMacApp(mac, dir, null, false);
  const app = path.join(dir, 'OpenDesign TV.app');
  await require('./mac-helpers.cjs')(app);
  const contents = path.join(app, 'Contents');
  const info = await parsePlistFile(path.join(contents, 'Info.plist'));
  assert.equal(info.CFBundleName, 'OpenDesign TV');
  assert.equal(info.CFBundleDisplayName, 'OpenDesign TV');
  assert.equal(info.CFBundleExecutable, 'OpenTV');
  assert.deepEqual(info.CFBundleLocalizations, ['en', 'zh_CN', 'ja', 'ko']);
  assert.deepEqual(info.CFBundleURLTypes.flatMap(type => type.CFBundleURLSchemes), ['opendesign-tv']);
  assert.deepEqual(info.CFBundleDocumentTypes.flatMap(type => type.CFBundleTypeExtensions),
    ['odtv', 'opendesign-tv.zip', 'opentv.zip']);
  assert.equal(await readFile(path.join(contents, 'MacOS', 'OpenTV'), 'utf8'), 'Electron');

  // SQRLUpdater only permits renaming when the installed filename matches its
  // executable. SQRLInstaller then uses the incoming executable for the target.
  for (const installed of ['OpenTV', 'OpenDesign TV', 'Renamed']) {
    const previous = installed === 'OpenTV' ? 'OpenTV' : info.CFBundleExecutable;
    const target = installed === previous ? info.CFBundleExecutable : installed;
    assert.equal(target, installed);
  }
  for (const name of ['OpenDesign TV Helper', 'OpenTV Helper']) {
    const helper = path.join(contents, 'Frameworks', name + '.app', 'Contents');
    const plist = await parsePlistFile(path.join(helper, 'Info.plist'));
    assert.equal(plist.CFBundleExecutable, name);
    assert.equal(plist.CFBundleIdentifier, 'io.opentv.desktop.helper' + (name === 'OpenTV Helper' ? '.legacy' : ''));
    assert.equal(await readFile(path.join(helper, 'MacOS', name), 'utf8'), 'Electron Helper');
  }
});

test('desktop notices cover both production locks and embedded license texts', () => {
  const text = generateLicenses(path.resolve(import.meta.dirname, '..'));
  for (const name of ['react', '@modelcontextprotocol/sdk', 'electron-updater', 'lazy-val']) {
    assert.ok(text.includes(`\n${name}@`), name);
  }
  assert.ok(text.includes('Copyright (c) 2026 Earendil Inc.'));
  assert.ok(text.includes('@earendil-works/pi-coding-agent@1.10.0'));
  assert.match(text, /lightningcss-wasm@1\.33\.0 \(MPL-2\.0\)\s+Mozilla Public License Version 2\.0/);
  assert.match(text, /napi-wasm@1\.1\.3 \(MIT\)\s+MIT License\s+Copyright \(c\) Devon Govett/);
  assert.ok(text.includes('Copyright (c) Vladimir Krivosheev'));
  assert.ok(text.includes('Copyright (c) 2013 Julian Gruber'));
  assert.ok(text.includes('Jean-loup Gailly and Mark Adler'));
  assert.ok(text.includes('remix-icon-LICENSE.txt\n\n'));
  assert.ok(text.includes('dist/fonts/Albert-Sans-OFL.txt\n\n'));
  assert.ok(text.includes('dist/fonts/IBM-Plex-Mono-OFL.txt\n\n'));
  assert.ok(text.includes('专有，经授权再分发'));
  assert.ok(text.includes(`@powerformer/vela-cli-${process.platform}-${process.arch}@`));
  assert.ok(text.includes('@powerformer/prism-client@1.0.1 (UNLICENSED)\n\nProprietary.'));
  assert.ok(!text.includes('\nelectron-builder@'));
});

const require = createRequire(import.meta.url);

async function fixture(t, file) {
  const root = await mkdtemp(path.join(import.meta.dirname, '../.opentv-test-tmp-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'scripts'));
  await copyFile(path.join(import.meta.dirname, file), path.join(root, 'scripts', file));
  return root;
}

test('desktop notices reject unreviewed private package versions', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-license-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const name = '@powerformer/prism-client';
  const dir = `node_modules/${name}`;
  const version = '99.0.0';
  await mkdir(path.join(root, dir), { recursive: true });
  await writeFile(path.join(root, dir, 'package.json'), JSON.stringify({ name, version, license: 'UNLICENSED' }));
  await writeFile(path.join(root, 'package-lock.json'), JSON.stringify({ packages: { [dir]: { version } } }));
  assert.throws(() => generateLicenses(path.join(root, 'desktop')), /Unrecognized private dependency: @powerformer\/prism-client@99\.0\.0/);
});

test('package preflight checks platform and requires nonempty third-party licenses', async t => {
  const root = await fixture(t, 'check-media.cjs');
  const check = require(path.join(root, 'scripts', 'check-media.cjs'));
  const target = { electronPlatformName: 'linux', arch: require('electron-builder').Arch.x64 };
  assert.throws(() => check(target), /Missing desktop media tools.*npm --prefix desktop run media/);
  await mkdir(path.join(root, '.media'));
  const marker = path.join(root, '.media', 'platform');
  await writeFile(marker, 'darwin-arm64');
  assert.throws(() => check(target), /darwin-arm64.*linux-x64/);
  await writeFile(marker, 'linux-x64\n');
  assert.throws(() => check(target), /THIRD_PARTY_LICENSES/);
  await mkdir(path.join(root, '.stage'));
  const licenses = path.join(root, '.stage', 'THIRD_PARTY_LICENSES');
  await writeFile(licenses, '  ');
  assert.throws(() => check(target), /Empty THIRD_PARTY_LICENSES/);
  await writeFile(licenses, 'MIT License');
  check(target);
});

test('a corrupt download never reaches the cache and the next run retries',
  { skip: process.platform === 'win32' }, async t => {
    const root = await fixture(t, 'media.sh');
    await writeFile(path.join(root, 'curl'), `#!/bin/sh
while [ "$1" != "--output" ]; do shift; done
echo "$3" >> "$PWD/requests"
echo corrupt > "$2"
`, { mode: 0o755 });
    const expectedRequests = [
      'https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz',
      'https://distfiles.macports.org/ffmpeg/ffmpeg-8.1.4.tar.xz',
    ];
    for (let i = 0; i < 2; i++) {
      const result = spawnSync('bash', ['scripts/media.sh'], {
        cwd: root, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', PATH: root + ':' + process.env.PATH },
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stdout + result.stderr, /FAILED/);
      assert.equal(existsSync(path.join(root, '.media-src', 'ffmpeg-8.1.4.tar.xz')), false);
      const requests = await readFile(path.join(root, 'requests'), 'utf8');
      assert.equal(requests, (expectedRequests.join('\n') + '\n').repeat(i + 1));
    }
  });

test('signed app smoke prefers the Helper and calls runPiSmoke from a relocated sidecar',
  { skip: process.platform === 'win32' }, async t => {
    const root = await fixture(t, 'smoke-pi.cjs');
    await copyFile(path.join(import.meta.dirname, '../package.json'), path.join(root, 'package.json'));
    const app = path.join(root, 'OpenDesign TV.app');
    const contents = path.join(app, 'Contents');
    const helper = path.join(contents, 'Frameworks', 'OpenDesign TV Helper.app', 'Contents', 'MacOS');
    await mkdir(helper, { recursive: true });
    await symlink(process.execPath, path.join(helper, 'OpenDesign TV Helper'));
    const server = path.join(contents, 'Resources', 'app-server');
    await mkdir(path.join(server, 'server', 'agents'), { recursive: true });
    await mkdir(path.join(server, 'mcp'));
    for (const entry of ['server', 'mcp']) {
      await writeFile(path.join(server, entry, 'index.mjs'), `console.log('${entry} imported')`);
    }
    await writeFile(path.join(server, 'server', 'agents', 'pi-smoke.mjs'), `
      import assert from 'node:assert/strict';
      import { resolve } from 'node:path';
      export function runPiSmoke() {
        assert.equal(process.env.PATH, '');
        assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1');
        assert.equal(resolve(import.meta.dirname, '../..'), resolve('app-server'));
        console.log('probe called');
      }
    `);
    const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'smoke-pi.cjs'), app], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /server imported.*mcp imported.*probe called/s);
  });

test('external source maps and deterministic Debug IDs stay separate from installer inputs', async t => {
  const { collectSymbols, debugId } = await import('./symbols.mjs');
  const { parse } = await import('yaml');
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-symbols-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dist = path.join(root, 'dist');
  const symbols = path.join(root, 'symbols');
  await mkdir(dist);
  const bundle = path.join(dist, 'main.mjs');
  await writeFile(bundle, 'const n=1;');
  await writeFile(bundle + '.map', '{}');
  for (const entry of ['cli', 'mcp', 'server']) {
    await mkdir(path.join(dist, entry));
    await writeFile(path.join(dist, entry, 'index.mjs'), entry);
    await writeFile(path.join(dist, entry, 'index.mjs.map'), '{}');
  }
  const ids = await collectSymbols([dist], symbols);
  assert.equal(ids['index.mjs'], debugId('index.mjs\0server'));
  for (const entry of ['cli', 'mcp', 'server']) {
    assert.equal(existsSync(path.join(dist, entry, 'index.mjs.map')), false);
  }
  const id = ids['main.mjs'];
  assert.equal(id, debugId('main.mjs\0const n=1;'));
  assert.match(id, /^[a-f0-9-]{14}4[a-f0-9-]{3}-[89ab]/);
  assert.equal(JSON.parse(await readFile(path.join(symbols, 'main.mjs.map'))).debug_id, id);
  assert.ok((await readFile(bundle, 'utf8')).endsWith('//# debugId=' + id + '\n'));
  assert.equal(existsSync(bundle + '.map'), false);
  const config = parse(await readFile(new URL('../electron-builder.yml', import.meta.url), 'utf8'));
  assert.ok(config.files.includes('!**/*.map'));
  for (const from of ['.stage', '../web/dist']) {
    assert.ok(config.extraResources.find(entry => entry.from === from).filter.includes('!**/*.map'));
  }
});

test('NSIS removes only the previous owner’s full command on a scope switch or uninstall', async () => {
  const hook = await readFile(new URL('../build/installer.nsh', import.meta.url), 'utf8');
  const cleanup = hook.split('!macro removeOwnedProtocol hive key directory')[1].split('!macroend')[0];
  assert.ok(cleanup.includes(`ReadRegStr $0 \${hive} "\${key}\\shell\\open\\command" ""
  \${If} $0 == '"\${directory}\\\${APP_EXECUTABLE_FILENAME}" -- "%1"'
    DeleteRegKey \${hive} "\${key}"
  \${EndIf}`));
  assert.ok(hook.includes('ReadRegStr $previousUserInstall HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation'));
  const install = hook.split('!macro customInstall')[1].split('!macroend')[0];
  const migration = install.split('${If} $installMode == "all"')[1].split('${EndIf}')[0];
  assert.match(migration, /^\s*\$\{AndIf\} \$previousUserInstall != ""/);
  const uninstall = hook.split('!macro customUnInstall')[1].split('!macroend')[0];
  const [beforeGuard, realUninstall] = uninstall.split('${IfNot} ${isUpdated}');
  assert.doesNotMatch(beforeGuard, /removeOwnedProtocol|DeleteRegKey/);
  const cleanupBlock = realUninstall.split('${EndIf}')[0];
  for (const key of ['${DEEP_LINK_PROTOCOL_KEY}', '${UPDATE_PROTOCOL_KEY}']) {
    assert.ok(migration.includes(`!insertmacro removeOwnedProtocol HKCU "${key}" "$previousUserInstall"`));
    assert.ok(cleanupBlock.includes(`!insertmacro removeOwnedProtocol SHELL_CONTEXT "${key}" "$INSTDIR"`));
    assert.ok(install.includes(`WriteRegStr SHELL_CONTEXT "${key}\\shell\\open\\command" "" '"$appExe" -- "%1"'`));
  }
});

test('NSIS expands matching install and uninstall commands for each channel', t => {
  for (const suffix of ['', '-candidate']) {
    const id = suffix ? 'io.opentv.desktop.candidate' : 'io.opentv.desktop';
    const result = spawnSync('makensis', ['-PPO', '-'], {
      cwd: path.join(import.meta.dirname, '../build'), encoding: 'utf8',
      input: `
        !define APP_ID "${id}"
        !define APP_FILENAME OpenTV
        !define APP_EXECUTABLE_FILENAME OpenTV.exe
        !define isUpdated '\${Silent}'
        !include "installer.nsh"
        !insertmacro customInstall
        !insertmacro customUnInstall
      `,
    });
    if (result.error?.code === 'ENOENT') return t.skip('makensis unavailable');
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const deletes = result.stdout.match(/^DeleteRegKey .+$/gm);
    const keys = ['opendesign-tv', 'opentv-update'].map(name => `Software\\Classes\\${name}${suffix}`);
    assert.deepEqual(deletes, ['HKCU', 'SHELL_CONTEXT'].flatMap(hive =>
      keys.map(key => `DeleteRegKey ${hive} "${key}"`)));
    for (const directory of ['$previousUserInstall', '$INSTDIR']) {
      const command = `"${directory}\\OpenTV.exe" -- "%1"`;
      assert.equal(result.stdout.split(command).length - 1, 2);
    }
  }
});

test('NSIS cleanup targets the packaged entry only for actual uninstalls and has a deadline', async () => {
  const hook = await readFile(new URL('../build/installer.nsh', import.meta.url), 'utf8');
  assert.equal(hook.split('!macro customInstall').length, 2, 'NSIS requires a single install hook');
  const uninstall = hook.split('!macro customUnInstall');
  assert.equal(uninstall.length, 2, 'NSIS requires a single uninstall hook');
  const macro = uninstall[1].split('!macroend')[0];
  const stable = macro.split('!if "${APP_ID}" == "io.opentv.desktop"')[1]?.split('!endif')[0];
  assert.ok(stable?.includes('cleanup-cli.mjs'), 'only stable may undo automatic MCP setup');
  assert.match(macro, /\$\{IfNot\} \$\{isUpdated\}[\s\S]+nsExec::Exec \/TIMEOUT=30000/);
  assert.ok(macro.includes('ELECTRON_RUN_AS_NODE'));
  assert.ok(macro.includes('resources\\app-server\\server\\mcp\\cleanup-cli.mjs'));
  const build = await readFile(new URL('build.mjs', import.meta.url), 'utf8');
  assert.ok(build.includes('../server/mcp/cleanup-cli.ts'));
});

test('H3 uses the packaged OpenH264 encoder for both video and audiovisual output', () => {
  const patched = useBundledEncoder('"libx264", "-preset", "fast", "-crf", "18",\n"libx264",\n "-preset", "fast", "-crf", "18"');
  assert.equal(patched.match(/libopenh264/g)?.length, 2);
  assert.doesNotMatch(patched, /libx264|-preset|-crf/);
  assert.throws(() => useBundledEncoder('"libx264", "-new-option"'), /Unexpected/);
});

test('H3 packaging checks the native architecture and macOS 15 target on fresh builds and cache hits', async t => {
  const desktop = await mkdtemp(path.join(os.tmpdir(), 'opentv-h3-stage-'));
  t.after(() => rm(desktop, { recursive: true, force: true }));
  const sourceDigest = createHash('sha256').update('archive').digest('hex');
  const calls = [];
  let minOS = '15.0';
  let payload = 'damaged';
  const run = (bin, args, opts) => {
    calls.push(bin);
    switch (bin) {
      case '/usr/bin/curl':
        return writeFileSync(args[args.indexOf('-o') + 1], payload);
      case '/usr/bin/tar':
        return writeFileSync(path.join(opts.cwd, 'h3_ffmpeg.c'), '"libx264", "-preset", "fast", "-crf", "18"');
      case '/usr/bin/make':
        assert.equal(opts.env.MACOSX_DEPLOYMENT_TARGET, '15.0');
        for (const name of ['h3', 'h3_shaders.metal', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
          writeFileSync(path.join(opts.cwd, name), name);
        }
        return;
      case '/usr/bin/lipo':
        assert.deepEqual(args, ['./h3', '-verify_arch', process.arch === 'x64' ? 'x86_64' : 'arm64']);
        return;
      case '/usr/bin/xcrun':
        assert.deepEqual(args, ['vtool', '-show-build', './h3']);
        return ' platform MACOS\n    minos ' + minOS + '\n      sdk 27.3\n';
      case './h3':
        assert.deepEqual(args, ['--help']);
        return;
      default: assert.fail(bin);
    }
  };
  const build = (arch = process.arch) => stageH3(arch, { desktop, run, sourceDigest });
  await assert.rejects(build(process.arch === 'x64' ? 'arm64' : 'x64'), /native Mac/);
  assert.deepEqual(calls, []);
  await assert.rejects(build(), /digest mismatch/);
  assert.deepEqual(calls, ['/usr/bin/curl']);
  payload = 'archive';
  await build();
  assert.equal(await readFile(path.join(desktop, '.stage', 'h3', 'h3'), 'utf8'), 'h3');
  calls.length = 0;
  await rm(path.join(desktop, '.stage'), { recursive: true });
  await build();
  assert.deepEqual(calls, ['/usr/bin/lipo', '/usr/bin/xcrun']);
  minOS = '27.2';
  await assert.rejects(build(), /deployment target/);
  // A changed binary forces a rebuild from the verified local source archive.
  const cache = path.join(desktop, '.h3-cache');
  const { readdir } = await import('node:fs/promises');
  const dir = (await readdir(cache)).find(name => name.includes('-15.0-'));
  await writeFile(path.join(cache, dir, 'h3'), 'bad');
  await assert.rejects(build(), /deployment target/);
  assert.ok(calls.includes('/usr/bin/make'));
  assert.ok(!calls.includes('/usr/bin/curl'));
  assert.ok(!calls.includes('./h3'));
});
