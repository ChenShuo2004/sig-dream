import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { parse, stringify } from 'yaml';
import { checkInstalledClients } from '../scripts/release/compatibility.ts';
import { assemble } from '../scripts/release/assemble.ts';
import { plan, sha256, sums, verify } from '../scripts/release/manifest.ts';
import { candidateCommit, checkPublication } from '../scripts/release/prepare-draft.ts';

const repo = 'nexu-io/opendesign-tv';
const date = '2026-12-16T09:15:10.697Z';

test('only accepts a successful candidate dispatch from this repository', () => {
  const run = {
    id: 123, path: '.github/workflows/desktop-candidate.yml', event: 'workflow_dispatch',
    head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'success', head_repository: { full_name: repo },
  };
  assert.equal(candidateCommit(run, repo, '123'), run.head_sha);
  for (const change of [
    { id: 124 }, { path: '.github/workflows/ci.yml' }, { event: 'pull_request' },
    { head_sha: 'main' }, { status: 'in_progress' }, { conclusion: 'failure' },
    { head_repository: { full_name: 'other/fork' } },
  ]) {
    assert.throws(() => candidateCommit({ ...run, ...change }, repo, '123'));
  }
});

test('automatic publication requires a main candidate with signed Windows and two notarized Macs', () => {
  const run = {
    id: 123, path: '.github/workflows/desktop-candidate.yml', event: 'workflow_dispatch', head_branch: 'main',
    head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'success', head_repository: { full_name: repo },
  };
  const workflow = parse(readFileSync(new URL('../.github/workflows/desktop-candidate.yml', import.meta.url), 'utf8'));
  const job = (pattern: RegExp) => ({
    conclusion: 'success',
    steps: workflow.jobs.package.steps.filter((step: { name?: string }) => pattern.test(step.name ?? ''))
      .map(({ name }: { name: string }) => ({ name, conclusion: 'success' })),
  });
  const mac = job(/^Sign and notarize/);
  const win = job(/^Verify NSIS/);
  const jobs = [mac, mac, win];
  const main = 'refs/heads/main';
  checkPublication(run, jobs, main, false);
  checkPublication(run, jobs, 'refs/heads/preview', true);
  assert.throws(() => checkPublication(run, jobs, 'refs/heads/other', false), /main/);
  assert.throws(() => checkPublication({ ...run, head_branch: 'other' }, jobs, main, false), /main/);
  assert.throws(() => checkPublication(run, [mac, win], main, false), /notarized/);
  win.steps[0].conclusion = 'skipped';
  assert.throws(() => checkPublication(run, jobs, main, false), /Windows/);
});

test('stable drafts and replacements reject unsigned candidates even without automatic sync', t => {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-sign-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = {
    id: 123, path: '.github/workflows/desktop-candidate.yml', event: 'workflow_dispatch', head_branch: 'main',
    head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'success', head_repository: { full_name: repo },
  };
  // Only the run and job lookups should happen before rejection.
  writeFileSync(join(dir, 'gh'), `#!/bin/sh
case "$2" in
  */runs/123) echo '${JSON.stringify(run)}' ;;
  */runs/123/jobs*) echo '{"jobs":[]}' ;;
  *) exit 42 ;;
esac
`, { mode: 0o755 });
  for (const replace of ['false', 'true']) {
    const result = spawnSync(process.execPath, ['scripts/release/prepare-draft.ts'], {
      encoding: 'utf8', env: {
        PATH: dir, CANDIDATE_RUN_ID: '123', GITHUB_REPOSITORY: repo, GITHUB_REF: 'refs/heads/main',
        RELEASE_TAG: 'v0.1.0', PRERELEASE: 'false', PUBLISH_AND_SYNC: 'false', REPLACE_EXISTING: replace, DRY_RUN: 'false',
      },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /both notarized Macs and verified Windows signing/);
  }
});

test('new drafts reject both tag spellings before uploading any asset', () => {
  const workflow = parse(readFileSync(new URL('../.github/workflows/desktop-release.yml', import.meta.url), 'utf8'));
  const create = workflow.jobs.release.steps.find((step: { run?: string }) => step.run?.includes('gh release create'));
  assert.equal(workflow.concurrency.queue, 'max');
  assert.doesNotMatch(workflow.concurrency.group, /inputs.tag/);
  const stub = `gh() {
    if [[ $1 == release ]]; then echo "unexpected upload"; return; fi
    case "$2" in
      --paginate) echo "$DRAFT" ;;
      */tags/"$EXISTING") printf '[{"ref":"refs/tags/%s"}]' "$EXISTING" ;;
      *) echo '[]' ;;
    esac
  }`;
  for (const [tag, existing, draft] of [
    ['v0.1.1', '0.1.1'], ['0.1.1', 'v0.1.1'], ['0.1.1', '0.1.1'], ['v0.1.1', '', '0.1.1'],
  ]) {
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', stub + '\n' + create.run], {
      encoding: 'utf8', env: { PATH: process.env.PATH, RELEASE_TAG: tag, EXISTING: existing, DRAFT: draft },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /already exists/);
    assert.doesNotMatch(result.stdout, /unexpected upload/);
  }
});

test('test-profile artifacts cannot be promoted even alongside a complete stable matrix', async t => {
  const { source, win, build } = fixture(t);
  renameSync(win.path, join(source, 'test-' + basename(win.path)));
  await assert.rejects(build(), /test profile/i);
});

function fixture(t: TestContext, prerelease = false, version = prerelease ? '0.1.1-test.3' : '0.1.0') {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-draft-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'source');
  const output = join(dir, 'assets');
  const tag = 'v' + version;
  const prefix = 'OpenDesign-TV-' + version + '-';
  const options = { tag, prerelease, dryRun: false };
  const expected: string[] = [sums, 'latest-mac.yml'];

  function artifact(runner: string, metadata: string, suffix: string) {
    const path = join(source, 'OpenDesign-TV-' + runner);
    mkdirSync(path, { recursive: true });
    const marker = join(path, 'candidate-api-env.txt');
    writeFileSync(marker, prerelease ? 'test' : 'prod');
    writeFileSync(join(path, 'candidate-update-channel.txt'), prerelease ? 'test' : 'stable');
    const url = prefix + suffix;
    const names = [url];
    if (url.endsWith('.zip')) names.push(url.replace(/zip$/, 'dmg'));
    if (!url.endsWith('.AppImage')) names.push(url + '.blockmap');
    for (const name of names) writeFileSync(join(path, name), name);
    expected.push(...names);
    if (metadata !== 'latest-mac.yml') expected.push(metadata);
    const sha512 = createHash('sha512').update(url).digest('base64');
    const primary = { url, sha512, size: url.length };
    const update = { version, files: [primary], path: url, sha512, releaseDate: date };
    const yaml = join(path, metadata);
    writeFileSync(yaml, stringify(update));
    return { path, marker, yaml, update, primary };
  }

  const arm = artifact('macos-26-arm64', 'latest-mac.yml', 'mac-arm64.zip');
  const intel = artifact('macos-15-intel-x64', 'latest-mac.yml', 'mac-x64.zip');
  const win = artifact('windows-2025-x64', 'latest.yml', 'win-x64-setup.exe');
  const linux = () => artifact('ubuntu-24.04-x64', 'latest-linux.yml', 'linux-x86_64.AppImage');
  return { source, output, arm, intel, win, linux, options, expected, build: () => assemble(source, output, options) };
}

for (const prerelease of [false, true]) {
  test(`assembles a sync-compatible ${prerelease ? 'test release with Linux' : '11-asset stable release'}`, async t => {
    const { output, arm, intel, win, linux, options, expected, build } = fixture(t, prerelease);
    if (prerelease) linux();
    await build();
    const files = readdirSync(output).sort();
    assert.deepEqual(files, expected.sort());
    const mac = parse(readFileSync(join(output, 'latest-mac.yml'), 'utf8'));
    assert.deepEqual(mac, { ...intel.update, files: [intel.primary, arm.primary] });
    assert.deepEqual(readFileSync(join(output, 'latest.yml')), readFileSync(win.yaml));
    const assets = await Promise.all(files.map(async name => ({
      name, size: readFileSync(join(output, name)).length, digest: 'sha256:' + await sha256(join(output, name)),
    })));
    const manifest = plan({ tag_name: options.tag, draft: false, published_at: date, prerelease, assets });
    await verify(manifest, output);
  });
}

test('skips screenshots, private symbols and desktop E2E reports alongside OpenTV and OpenDesign-TV candidates', async t => {
  const { source, output, win, expected, build } = fixture(t);
  renameSync(win.path, join(source, 'OpenTV-windows-2025-x64'));
  for (const name of ['ui-smoke-screenshots-stage-Windows-x64', 'ui-smoke-screenshots-combined', 'desktop-symbols-Windows-x64']) {
    const dir = join(source, name);
    mkdirSync(dir);
    writeFileSync(join(dir, 'windows-home.png'), 'screenshot');
  }
  for (const platform of ['macOS-x64', 'macOS-arm64', 'Linux-x64', 'Windows-x64']) {
    mkdirSync(join(source, 'desktop-e2e-' + platform, 'html'), { recursive: true });
  }
  const unexpected = join(source, 'unrelated-artifact');
  mkdirSync(unexpected);
  await assert.rejects(build(), /Missing candidate-api-env.txt in unrelated-artifact/);
  rmSync(unexpected, { recursive: true });
  await build();
  assert.deepEqual(readdirSync(output).sort(), expected.sort());
});

test('rejects missing installers, updater payloads and blockmaps', async t => {
  for (const suffix of ['x64.dmg', 'arm64.zip', 'x64.zip.blockmap', 'setup.exe', 'setup.exe.blockmap']) {
    const { source, build } = fixture(t);
    const file = readdirSync(source, { recursive: true, encoding: 'utf8' }).find(name => name.endsWith(suffix))!;
    rmSync(join(source, file));
    await assert.rejects(build(), /Missing/);
  }
  const { intel, build } = fixture(t);
  rmSync(intel.path, { recursive: true });
  await assert.rejects(build(), /mac-x64/);
});

test('verifies both Mac architectures, Windows and Linux against their own files', async t => {
  for (const field of ['size', 'sha512', 'version', 'path', 'url', 'duplicate', 'legacyHash']) {
    const { arm, intel, win, linux, build } = fixture(t);
    const item = { size: arm, sha512: intel, version: win, path: win, url: linux(), duplicate: intel, legacyHash: arm }[field]!;
    if (field === 'size') item.primary.size++;
    if (field === 'sha512') item.update.sha512 = item.primary.sha512 = 'wrong';
    if (field === 'legacyHash') item.update.sha512 = 'wrong';
    if (field === 'version') item.update.version = '1.0.0';
    if (field === 'path') item.update.path = arm.primary.url;
    if (field === 'url') item.primary.url = '../' + item.primary.url;
    if (field === 'duplicate') item.update.files.push(item.primary);
    writeFileSync(item.yaml, stringify(item.update, { aliasDuplicateObjects: false }));
    await assert.rejects(build(), /mismatch|Invalid|Unexpected/);
  }
});

test('enforces tag and channel consistency, allowing unmarked legacy artifacts only for dry runs', async t => {
  const { arm, options, build } = fixture(t);
  options.tag = 'v0.2.0';
  await assert.rejects(build(), /Missing/);
  options.tag = 'v0.1.0-test.1';
  await assert.rejects(build(), /test channel/);
  options.tag = 'v0.1.0';
  writeFileSync(arm.marker, 'test');
  await assert.rejects(build(), /environment mismatch/);
  rmSync(arm.marker);
  await assert.rejects(build(), /Missing candidate-api-env/);
  options.dryRun = true;
  await build();
});

test('only legacy production candidates can omit the update channel with a warning', async t => {
  const warning = t.mock.method(console, 'warn', () => {});
  for (const [version, prerelease] of [['0.1.2', false], ['0.1.3', false], ['0.1.2', true]] as const) {
    const { arm, win, intel, build } = fixture(t, prerelease, version);
    for (const artifact of [arm, intel, win]) rmSync(join(artifact.path, 'candidate-update-channel.txt'));
    if (version === '0.1.2' && !prerelease) {
      await build();
      assert.equal(warning.mock.callCount(), 3);
      assert.match(String(warning.mock.calls[0].arguments), /stable/);
    } else await assert.rejects(build(), /Missing candidate-update-channel/);
  }
});

test('test updates are independent of API selection and reject cross-channel artifacts', async t => {
  const { arm, win, build } = fixture(t, true);
  writeFileSync(arm.marker, 'prod');
  const marker = join(win.path, 'candidate-update-channel.txt');
  for (const channel of ['stable', 'none']) {
    writeFileSync(marker, channel);
    await assert.rejects(build(), /Update channel mismatch/);
  }
  writeFileSync(marker, 'test');
  await build();
});

test('workflow only creates new tags and waits for full promotion to set Latest', () => {
  const path = new URL('../.github/workflows/desktop-release.yml', import.meta.url);
  const workflow = parse(readFileSync(path, 'utf8'));
  const { inputs } = workflow.on.workflow_dispatch;
  assert.equal(inputs.publish_and_sync.default, false);
  assert.equal(inputs.replace_existing, undefined);
  assert.equal(inputs.dry_run.default, true);
  const steps = workflow.jobs.release.steps;
  const draft = steps.find((step: { run?: string }) => step.run?.includes('gh release create'));
  assert.equal(draft.if, 'inputs.dry_run == false');
  assert.match(draft.run, /--latest=false/);
  assert.match(draft.run, /draft=\(--draft\)/);
  assert.match(draft.run, /if \[\[ "\$PUBLISH_AND_SYNC" == true \]\]; then draft=\(\)/);
  assert.match(draft.run, /"\$\{draft\[@\]\}" --target "\$CANDIDATE_SHA"/);
  const { sync } = workflow.jobs;
  assert.equal(sync.needs, 'release');
  assert.equal(sync.if, 'inputs.publish_and_sync && !inputs.dry_run');
  assert.equal(sync.uses, './.github/workflows/release-sync.yml');
  assert.deepEqual(sync.with, { tag: '${{ inputs.tag }}', dry_run: false, notify: true,
    staging_percentage: '${{ inputs.staging_percentage }}', mac_percentage: '${{ inputs.mac_percentage }}',
    windows_percentage: '${{ inputs.windows_percentage }}', require_sync: true });
  const target = parse(readFileSync(new URL('../.github/workflows/release-sync.yml', import.meta.url), 'utf8'));
  assert.equal(target.on.workflow_call.inputs.dry_run.default, true);
  assert.deepEqual(Object.keys(sync.secrets).sort(), Object.keys(target.on.workflow_call.secrets).sort());
});

test('real merged Mac and NSIS YAML must remain usable by the installed stable updater', async t => {
  const { output, build, options } = fixture(t);
  await build();
  const files = readdirSync(output);
  const assets = await Promise.all(files.map(async name => ({
    name, size: readFileSync(join(output, name)).length, digest: 'sha256:' + await sha256(join(output, name)),
  })));
  const manifest = plan({ tag_name: options.tag, draft: false, published_at: date, prerelease: false, assets });
  checkInstalledClients(manifest, output);
  const path = join(output, 'latest-mac.yml');
  const feed = parse(readFileSync(path, 'utf8'));
  feed.files.pop();
  writeFileSync(path, stringify(feed));
  assert.throws(() => checkInstalledClients(manifest, output), /Installed desktop/);
});
