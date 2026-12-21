import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parse } from 'yaml';

const workflow = parse(readFileSync(new URL('../.github/workflows/desktop-candidate.yml', import.meta.url), 'utf8'));
const { validate, package: pkg } = workflow.jobs;
const plan = validate.steps.find((step: { id?: string }) => step.id === 'plan');

function matrix(overrides: Record<string, string> = {}) {
  const output = execFileSync('bash', ['-eo', 'pipefail', '-c', plan.run.replace('>> "$GITHUB_OUTPUT"', '')], {
    encoding: 'utf8', stdio: 'pipe',
    env: {
      ...process.env, PROFILE: 'release', SIGN: 'true', NOTARIZE: 'true',
      WINDOWS_SIGNER: 'ssign', MAC_ARM64_RUNNER: workflow.on.workflow_dispatch.inputs.mac_arm64_runner.default, INCLUDE_MAC_X64: 'false', INCLUDE_LINUX: 'false',
      ...overrides,
    },
  });
  return JSON.parse(output.trim().replace(/^matrix=/, '')).include;
}

test('automatic updates isolate test APIs and require signed release builds', () => {
  const { inputs } = workflow.on.workflow_dispatch;
  const step = validate.steps.find((s: { id?: string }) => s.id === 'channel');
  assert.equal(inputs.update_channel.default, 'auto');
  assert.equal(validate.outputs.update_channel, '${{ steps.channel.outputs.channel }}');
  function channel(api = 'prod', requested = inputs.update_channel.default, profile = 'release', sign = true, certum = true) {
    const output = execFileSync('bash', ['-eo', 'pipefail', '-c', step.run.replace('>> "$GITHUB_OUTPUT"', '')], {
      encoding: 'utf8', stdio: 'pipe', env: { API_ENV: api, UPDATE_CHANNEL: requested },
    });
    return runInNewContext(pkg.env.OPENTV_UPDATE_CHANNEL.slice(3, -2), {
      inputs: { profile, sign }, matrix: { certum, runner: 'windows-2025' },
      startsWith: (s: string, prefix: string) => s.startsWith(prefix),
      needs: { validate: { outputs: { update_channel: output.trim().replace(/^channel=/, '') } } },
    });
  }
  assert.equal(channel(), 'stable');
  assert.equal(channel('test'), 'test');
  assert.equal(channel('prod', 'test'), 'test');
  assert.equal(channel('test', 'none'), 'none');
  assert.throws(() => channel('test', 'stable'));
  assert.equal(channel('test', 'auto', 'test'), 'none');
  assert.equal(channel('prod', 'auto', 'release', false), 'none');
  assert.equal(channel('test', 'auto', 'release', true, false), 'none');
});

test('release keeps both default platforms, optional architectures and signing checks', () => {
  const { inputs } = workflow.on.workflow_dispatch;
  assert.equal(inputs.profile.default, 'release');
  assert.equal(inputs.api_env.default, 'prod');
  assert.equal(inputs.enable_pricing, undefined);
  assert.equal(inputs.mac_arm64_runner.default, 'opentv-macos-arm64');
  assert.deepEqual(matrix(), [
    { runner: 'windows-2025', arch: 'x64', certum: true },
    { runner: 'macos-15', host: 'opentv-macos-arm64', arch: 'arm64' },
  ]);
  const full = matrix({ INCLUDE_MAC_X64: 'true', INCLUDE_LINUX: 'true', MAC_ARM64_RUNNER: 'macos-26' });
  assert.deepEqual(full.map((job: { runner: string }) => job.runner),
    ['windows-2025', 'macos-26', 'macos-15-intel', 'ubuntu-24.04']);
  assert.equal(full[1].host, 'macos-26');
  assert.equal(matrix({ MAC_ARM64_RUNNER: 'blacksmith-6vcpu-macos-15' })[1].host, 'blacksmith-6vcpu-macos-15');
  assert.equal(matrix({ MAC_ARM64_RUNNER: 'macos-15' })[1].host, 'macos-15');
  assert.throws(() => matrix({ MAC_ARM64_RUNNER: 'invalid' }));
  assert.throws(() => matrix({ SIGN: 'false' }));
  assert.throws(() => matrix({ WINDOWS_SIGNER: 'invalid' }));
  assert.equal(matrix({ SIGN: 'false', NOTARIZE: 'false' })[0].certum, false);
});

test('test builds exactly the selected platform without Certum, Intel or notarization', () => {
  const single = (platform: string, sign = 'true') => matrix({
    PROFILE: 'test', TEST_PLATFORM: platform, INCLUDE_LINUX: 'true', INCLUDE_MAC_X64: 'true',
    SIGN: sign, NOTARIZE: 'false',
  });
  assert.deepEqual(single('windows'), [{ runner: 'windows-2025', arch: 'x64', certum: false }]);
  assert.deepEqual(single('mac-arm64'), [{ runner: 'macos-15', host: 'opentv-macos-arm64', arch: 'arm64' }]);
  assert.deepEqual(single('linux'), [{ runner: 'ubuntu-24.04', arch: 'x64' }]);
  assert.throws(() => single('mac-arm64', 'false'));
  assert.throws(() => single('mac-x64'));
  assert.match(workflow.env.NOTARIZE, /inputs.profile == 'release' && inputs.notarize/);
  assert.match(validate.steps[0].if, /inputs.profile == 'release'/);
  assert.match(pkg.environment, /matrix.certum && .*'windows-signing'/);
  const steps = pkg.steps;
  const index = (name: string) => steps.findIndex((step: { name?: string }) => step.name === name);
  assert.match(steps[index('Sign macOS app without notarization')].if, /inputs.sign && env.NOTARIZE != 'true'/);
  assert.match(steps[index('Sign and notarize macOS app and DMG')].if, /inputs.sign && env.NOTARIZE == 'true'/);
  const upload = index('Upload candidates and update metadata');
  assert.ok(index('Verify candidate files and update metadata') < upload && upload < index('Save Electron cache to R2'));
});

test('preview jobs pin test mode and the hosted signing runner', () => {
  const preview = {
    PREVIEW_ID: 'pr-32', PREVIEW_SHA: 'a'.repeat(40), PREVIEW_ENV: 'test', PROFILE: 'test',
    TEST_PLATFORM: 'mac-arm64', MAC_ARM64_RUNNER: 'macos-15', NOTARIZE: 'false',
  };
  assert.deepEqual(matrix(preview), [{ runner: 'macos-15', host: 'macos-15', arch: 'arm64' }]);
  assert.deepEqual(matrix({ ...preview, PREVIEW_ID: 'nightly' }), matrix(preview));
  for (const invalid of [{ PREVIEW_ID: 'pr-0' }, { PREVIEW_ID: '../bad' }, { PREVIEW_ID: '' }, { PREVIEW_SHA: 'main' }, { PREVIEW_ENV: 'prod' },
    { PROFILE: 'release' }, { MAC_ARM64_RUNNER: 'opentv-macos-arm64' }]) {
    assert.throws(() => matrix({ ...preview, ...invalid }));
  }
});

test('only branch builds outside main supersede each other and pending signers queue', () => {
  const condition = "github.ref_type == 'branch' && github.ref != 'refs/heads/main'";
  assert.equal(workflow.concurrency.group, 'desktop-candidate-${{ ' + condition + " && github.ref || inputs.preview_sha && format('{0}-{1}', github.run_id, inputs.test_platform) || github.run_id }}");
  assert.equal(workflow.concurrency['cancel-in-progress'], '${{ ' + condition + ' }}');
  assert.equal(pkg.concurrency.queue, 'max');
});

test('Linux test builds skip screenshot collection while Windows and Mac require screenshots', () => {
  const { screenshots } = workflow.jobs;
  // This job condition uses boolean operators shared by Actions and JavaScript.
  const condition = screenshots.if.slice(3, -2);
  const collect = (profile: string, platform: string, result = 'success', cancelled = false) =>
    runInNewContext(condition, {
      inputs: { profile, test_platform: platform },
      needs: { package: { result } },
      cancelled: () => cancelled,
    });
  assert.equal(collect('test', 'linux'), false);
  assert.equal(collect('test', 'windows'), true);
  assert.equal(collect('test', 'mac-arm64'), true);
  assert.equal(collect('release', 'linux'), true);
  assert.equal(collect('test', 'windows', 'failure'), true);
  assert.equal(collect('test', 'mac-arm64', 'skipped'), false);
  assert.equal(collect('release', 'windows', 'failure', true), false);

  const stage = pkg.steps.find((step: { with?: { name?: string } }) =>
    step.with?.name?.startsWith('ui-smoke-screenshots-stage-'));
  assert.equal(stage.with['if-no-files-found'], 'error');
  assert.equal(screenshots.steps.at(-1).with['if-no-files-found'], 'error');
});

test('preview checkouts do not receive Sentry settings or require candidate symbol artifacts', () => {
  const step = (name: string) => pkg.steps.find((entry: { name?: string }) => entry.name === name);
  const build = step('Build application');
  for (const key of ['OPENTV_DESKTOP_SOURCEMAPS', 'OPENTV_SENTRY_DSN', 'OPENTV_SENTRY_NATIVE_REPORTS']) {
    assert.match(build.env[key], /!inputs\.preview_sha && .* \|\| ''/);
  }
  const archive = step('Archive desktop symbols separately from installers');
  assert.match(archive.if, /!inputs\.preview_sha/);
  assert.equal(archive.with['if-no-files-found'], 'error');
});

test('signed Windows smoke uses the same synchronous uninstall as the lifecycle suite', () => {
  const smoke = pkg.steps.find((step: { id?: string }) => step.id === 'windows_ui');
  assert.equal(smoke.env.OPENTV_REQUIRE_NSIS_LOG, '1');
  assert.match(smoke.run, /desktop\/e2e\/windows\.ps1 Uninstall.*-Root.*-Report[\s\S]+node desktop\/e2e\/install\.mjs/);
  assert.doesNotMatch(smoke.run, /Start-Process/);
});

test('upgrade requires successful signing checks for the selected architectures before download', () => {
  const check = parse(readFileSync(new URL('../.github/workflows/desktop-install-check.yml', import.meta.url), 'utf8'));
  const select = check.jobs.verify.steps.find((step: { run?: string }) => step.run?.includes('candidateCommit')).run;
  assert.match(select, /jobs\?per_page=100.*jobs\.json[\s\S]*const verified[\s\S]*gh run download/);
  const guard = select.slice(select.indexOf('const verified'), select.indexOf('\nJS\n'));
  const job = (arch: string, name: string, conclusion = 'success') => {
    assert.ok(pkg.steps.some((step: { name?: string }) => step.name === name));
    return { name: 'package (runner, ' + arch + ')', conclusion: 'success', steps: [{ name, conclusion }] };
  };
  const windows = 'Verify NSIS installer and every installed Windows executable and DLL';
  const mac = 'Verify signed macOS app';
  const verify = (...jobs: unknown[]) => runInNewContext(guard, { result: { jobs } });
  verify(job('x64', windows), job('arm64', mac));
  assert.throws(() => verify(job('x64', windows, 'skipped'), job('arm64', mac)), /Expected signed/);
  assert.throws(() => verify(job('x64', windows), job('x64', mac)), /Expected signed/);
  assert.throws(() => verify(job('x64', windows), job('arm64', mac, 'failure')), /Expected signed/);
});

test('desktop previews supply the reusable candidate contract and resolve a valid update channel', () => {
  const caller = parse(readFileSync(new URL('../.github/workflows/pr-desktop-preview.yml', import.meta.url), 'utf8'));
  const { inputs, secrets } = workflow.on.workflow_call;
  const channel = validate.steps.find((s: { id?: string }) => s.id === 'channel');
  const output = execFileSync('bash', ['-eo', 'pipefail', '-c', channel.run.replace('>> "$GITHUB_OUTPUT"', '')], {
    encoding: 'utf8', stdio: 'pipe',
    env: { API_ENV: inputs.api_env.default, UPDATE_CHANNEL: inputs.update_channel?.default ?? '' },
  });
  assert.equal(output.trim(), 'channel=none');
  for (const call of [caller.jobs.build, caller.jobs.contract]) {
    for (const [name, value] of Object.entries(call.with)) {
      assert.equal(inputs[name]?.type, typeof value, name);
    }
    for (const name of Object.keys(inputs)) {
      if (inputs[name].required) assert.ok(Object.hasOwn(call.with, name), name);
    }
    for (const name of Object.keys(call.secrets ?? {})) assert.ok(Object.hasOwn(secrets, name), name);
    for (const name of Object.keys(secrets)) {
      if (secrets[name].required) assert.ok(Object.hasOwn(call.secrets ?? {}, name), name);
    }
    const permissions = call.permissions ?? caller.permissions;
    for (const job of Object.values(workflow.jobs) as { permissions?: Record<string, string> }[]) {
      for (const [scope, access] of Object.entries(job.permissions ?? workflow.permissions)) {
        assert.equal(permissions[scope], access, scope);
      }
    }
  }
});
