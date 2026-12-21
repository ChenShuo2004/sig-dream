import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { ProviderService } from '../server/providers/store.ts';
import { DesktopAccount } from '../server/providers/desktop-account.ts';
import { type SecretBox } from '../server/providers/desktop-secrets.ts';
import { atomicWrite, restrictWindows } from '../server/agent-models/engine/io.ts';
import { preparePrivateDirectory, writePrivateConfig } from '../server/providers/private-config.ts';

async function fixture(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'opentv-private-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');
  const values = new Map<string, string>();
  const box: SecretBox = async (operation, value) => {
    if (operation === 'seal') {
      const id = 'ciphertext-' + values.size;
      values.set(id, value);
      return id;
    }
    if (!values.has(value)) throw new Error('Locked');
    return values.get(value)!;
  };
  return { dir, file, box, values };
}

const provider = { id: 'private-stub', kind: 'openai-compatible', enabled: true, baseUrl: 'https://stub.invalid/v1' } as const;

test('desktop migrates once, binds the key to the endpoint and preserves it during unrelated CLI writes', async t => {
  const { file, box, values } = await fixture(t);
  const apiKey = 'test-provider-value';
  await writeFile(file, JSON.stringify({ providers: [{ ...provider, apiKey }], other: 123 }));
  const desktop = new ProviderService(file, box);
  await Promise.all([desktop.listProviders(), desktop.listProviders()]);
  assert.equal(values.size, 1);
  const disk = await readFile(file, 'utf8');
  assert.ok(!disk.includes(apiKey));
  assert.equal(JSON.parse(disk).other, 123);
  assert.equal(JSON.parse(disk).providers[0].encryptedApiKey, 'ciphertext-0');
  const cli = new ProviderService(file);
  assert.equal(await cli.getAgentProviderApiKey(provider), '');
  await assert.rejects(cli.upsertProvider({ ...provider, apiKey: 'replacement' }), /Desktop/);
  await cli.updateUserSettings({ locale: 'en-US' });
  const reopened = new ProviderService(file, box);
  assert.equal(await reopened.getAgentProviderApiKey(provider), apiKey);
  const saved = await reopened.upsertProvider({ ...provider, name: 'New title' });
  assert.equal(saved.hasApiKey, true);
  assert.ok(!('encryptedApiKey' in saved) && !('apiKey' in saved));
  await assert.rejects(reopened.upsertProvider({ ...provider, baseUrl: 'https://another.invalid' }), /Re-enter/);
  await reopened.upsertProvider({ ...provider, apiKey: 'changed-test-value' });
  assert.equal(await reopened.getAgentProviderApiKey(provider), 'changed-test-value');
  assert.ok(!(await readFile(file, 'utf8')).includes('changed-test-value'));
  const data = JSON.parse(await readFile(file, 'utf8'));
  data.providers[0].baseUrl = 'https://different.invalid';
  await writeFile(file, JSON.stringify(data));
  await assert.rejects(reopened.listProviders(), /endpoint/);
  await reopened.upsertProvider({ ...provider, apiKey: '' });
  assert.equal(await reopened.getAgentProviderApiKey(provider), '');
  assert.ok(!(await readFile(file, 'utf8')).includes('encryptedApiKey'));
});

test('failed migration and failed private ACL do not overwrite the previous record', async t => {
  const { file, dir } = await fixture(t);
  const old = JSON.stringify({ providers: [{ ...provider, apiKey: 'legacy-fixture' }] });
  await writeFile(file, old);
  const locked = async () => { throw new Error('Locked'); };
  const service = new ProviderService(file, locked);
  const entry = (await service.listProviders()).find(p => p.id === provider.id)!;
  assert.equal(entry.credentialError, 'KEYCHAIN_UNAVAILABLE');
  assert.equal(entry.enabled, false);
  assert.equal(entry.hasApiKey, false);
  assert.ok(!JSON.stringify(entry).includes('legacy-fixture'));
  await assert.rejects(service.upsertProvider({ ...provider, apiKey: 'new-fixture' }), { code: 'KEYCHAIN_UNAVAILABLE' });
  await assert.rejects(atomicWrite(file, 'new', undefined, 'required', locked), /Locked/);
  assert.equal(await readFile(file, 'utf8'), old);
  await service.updateUserSettings({ locale: 'en-US' });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).providers, JSON.parse(old).providers);
  assert.deepEqual(await readdir(dir), ['config.json']);
});

test('private directories and files are restricted and reject symlink destinations', async t => {
  const { dir, file } = await fixture(t);
  await writePrivateConfig(file, 'original');
  const literal = dir + " & 'literal'";
  await restrictWindows(literal, async (command, params, options) => {
    assert.equal(path.win32.basename(command), 'powershell.exe');
    assert.ok(!params.join(' ').includes(literal));
    assert.equal(options.env?.OPENTV_PRIVATE_DIRECTORY, literal);
    assert.match(params.at(-1)!, /D:P\(A;OICI;FA/);
    return { stdout: '' };
  }, true);
  if (process.platform === 'win32') {
    // Check effective SID-based rules without depending on icacls localization.
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference = 'Stop'
      $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
      foreach ($item in @($env:PRIVATE_DIR, $env:PRIVATE_FILE)) {
        # Use Windows PowerShell's .NET Framework APIs directly. A pwsh parent
        # can supply an incompatible Microsoft.PowerShell.Security module.
        if ($item -eq $env:PRIVATE_DIR) { $acl = [System.IO.Directory]::GetAccessControl($item) }
        else { $acl = [System.IO.File]::GetAccessControl($item) }
        $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
        if (!$acl.AreAccessRulesProtected -or $rules.Count -ne 1) {
          $kind = if ($item -eq $env:PRIVATE_DIR) { 'directory' } else { 'file' }
          $summary = foreach ($ace in $rules) {
            "self=$($ace.IdentityReference.Value -eq $sid), inherited=$($ace.IsInherited), rights=$($ace.FileSystemRights)"
          }
          throw "$kind protected=$($acl.AreAccessRulesProtected) expected one private grant, found $summary"
        }
        $rule = $rules[0]
        if ($rule.IdentityReference.Value -ne $sid -or $rule.AccessControlType -ne 'Allow' -or
            $rule.FileSystemRights -ne 'FullControl') { throw 'Missing private full control' }
        if ($item -eq $env:PRIVATE_DIR -and [int]$rule.InheritanceFlags -ne 3) { throw 'Missing OI/CI' }
      }
    `], { env: { ...process.env, PRIVATE_DIR: dir, PRIVATE_FILE: file } });
    return;
  }
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const link = path.join(dir, 'link');
  await symlink(file, link);
  await assert.rejects(new ProviderService(link).updateUserSettings({}), /symbolic link/i);
  const alias = path.join(dir, 'alias');
  await symlink(dir, alias);
  await assert.rejects(preparePrivateDirectory(alias), /symbolic link/i);
  assert.equal(await readFile(file, 'utf8'), 'original');
});

test('desktop account migrates private Vela profiles, cleans interrupted handoffs and never reimports after logout', async t => {
  const { file, dir, box } = await fixture(t);
  const profile = { controlKey: 'fixture-control', runtimeKey: 'fixture-runtime' };
  await writeFile(file, JSON.stringify({ profiles: { prod: profile } }));
  const account = () => new DesktopAccount<typeof profile>(dir, box);
  const first = account();
  assert.deepEqual(await first.read(async privateFile => { assert.ok(privateFile); return profile; }), profile);
  assert.doesNotMatch(await readFile(file, 'utf8'), /fixture-control|fixture-runtime/);
  const handoff = await first.handoff();
  await writeFile(path.join(handoff, 'config.json'), 'unfinished');
  const restarted = account();
  const unexpected = async () => assert.fail('unexpected shared profile fallback');
  assert.deepEqual(await restarted.read(unexpected), profile);
  assert.deepEqual(await readdir(dir), ['config.json']);
  await restarted.save(null);
  await restarted.save(profile, () => false);
  assert.equal(await account().read(unexpected), null);
});

test('standalone writes remain usable without Electron', async t => {
  const { file } = await fixture(t);
  await new ProviderService(file).upsertProvider({ ...provider, apiKey: 'cli-fixture' });
  assert.equal(await new ProviderService(file).getAgentProviderApiKey(provider), 'cli-fixture');
});

test('desktop login, account refresh and logout use the private child channel and never touch shared Vela state',
  { skip: process.platform === 'win32', timeout: 30000 }, async t => {
    const { attachSecretBridge } = await import('../desktop/src/secret-bridge.ts');
    const { dir } = await fixture(t);
    const vela = path.join(dir, 'mock-vela');
    const shared = path.join(dir, '.amr');
    await preparePrivateDirectory(shared);
    await writeFile(path.join(shared, 'config.json'), '{}');
    await writeFile(vela, `#!/bin/sh
case "$1" in
  --version) echo mock ;;
  login)
    if test -f "$HOME/logout-called"; then
      echo 'unfinished' > "$AMR_HOME/config.json"
      echo 'Open this URL to continue: https://open-design.ai/authorize'
      exec sleep 60
    fi
    echo '{"profiles":{"prod":{"controlKey":"control-fixture","runtimeKey":"runtime-fixture"}}}' > "$AMR_HOME/config.json" ;;
  logout)
    grep -q 'control-fixture' "$AMR_HOME/config.json" && touch "$HOME/logout-called" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
    const script = path.join(dir, 'login.mjs');
    await writeFile(script, `
      import assert from 'node:assert/strict';
      import { readFile, readdir } from 'node:fs/promises';
      import { join } from 'node:path';
      import { startLogin, getAccountStatus, logoutOpenDesign, cancelPendingLogin } from '${new URL('../server/providers/opendesign.ts', import.meta.url).href}';
      let verified = false;
      globalThis.fetch = async (url, init) => {
        assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer control-fixture');
        const route = new URL(url).pathname;
        if (route === '/api/v1/me') {
          verified = true;
          return Response.json({ id: 'fixture-id' });
        }
        return Response.json(route.endsWith('/workspaces') ? { items: [] } : { balanceUsd: 1 });
      };
      await startLogin();
      const status = await getAccountStatus(true);
      assert.ok(verified && status.signedIn);
      assert.equal(status.userId, 'fixture-id');
      const home = join(process.env.HOME, '.opentv', 'prod', 'desktop-account');
      assert.deepEqual(await readdir(home), ['config.json']);
      const raw = await readFile(join(home, 'config.json'), 'utf8');
      assert.ok(JSON.parse(raw).encryptedProfile);
      assert.doesNotMatch(raw, /control-fixture|runtime-fixture/);
      assert.equal((await logoutOpenDesign()).signedIn, false);
      assert.ok((await startLogin()).loginPending);
      assert.ok((await readdir(home)).some(name => name.startsWith('handoff-')));
      await cancelPendingLogin();
      assert.deepEqual(await readdir(home), ['config.json']);
      process.disconnect();
    `);
    const child = fork(script, [], {
      execArgv: ['--experimental-strip-types'],
      env: { HOME: dir, PATH: process.env.PATH, AMR_HOME: shared, OPENTV_API_ENV: 'prod',
        OPENTV_SAFE_STORAGE: '1', OPENTV_VELA_BIN: vela, OPENTV_TELEMETRY: '0' },
    });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    attachSecretBridge(child, {
      isAsyncEncryptionAvailable: async () => true,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptStringAsync: async value => Buffer.from(value),
      decryptStringAsync: async value => ({ result: value.toString() }),
    });
    assert.equal((await once(child, 'exit'))[0], 0);
    assert.equal(await readFile(path.join(shared, 'config.json'), 'utf8'), '{}');
    assert.equal(await readFile(path.join(dir, 'logout-called'), 'utf8'), '');
  });

test('managed stdio uses desktop keys and login after migration, isolates profiles and reports an offline desktop',
  { timeout: 90_000 }, async t => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const { buildManagedLauncherSource } = await import('../server/mcp/hosts.ts');
    const { attachSecretBridge } = await import('../desktop/src/secret-bridge.ts');
    const { dir } = await fixture(t);
    const home = path.join(dir, '.opentv');
    const projectsDir = path.join(dir, 'projects');
    const file = path.join(home, 'config.json');
    await preparePrivateDirectory(home);
    const launcher = path.join(home, 'run-mcp.mjs');
    await writeFile(launcher, buildManagedLauncherSource({ repoRoot: process.cwd(), projectsDir, desktopAppVersion: '0.1.2' }));
    await writeFile(file, JSON.stringify({ providers: [{ ...provider, apiKey: 'fixture-byok' }] }));
    const env = {
      HOME: dir, USERPROFILE: dir, OPENTV_HOME: home, OPENTV_PROJECTS_DIR: projectsDir,
      OPENTV_CONFIG_PATH: file, OPENTV_API_ENV: 'prod', AMR_HOME: path.join(dir, '.amr'),
      OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off', OPENTV_AUTO_CONNECT_MCP: '0',
    };
    const connect = async (overrides = {}) => {
      const client = new Client({ name: 'desktop-bridge-test', version: '1' });
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [launcher], env: { ...env, ...overrides } }));
      t.after(() => client.close());
      return client;
    };
    const before = await connect();
    const sidecar = fork(new URL('./fixtures/desktop-sidecar.ts', import.meta.url), [], {
      execArgv: ['--experimental-strip-types'],
      env: { ...env, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        TEMP: dir, TMP: dir, TMPDIR: dir, OPENTV_SAFE_STORAGE: '1', OPENTV_DESKTOP_APP: '1' },
    });
    t.after(() => { if (sidecar.exitCode === null) sidecar.kill(); });
    let locked = false;
    attachSecretBridge(sidecar, {
      isAsyncEncryptionAvailable: async () => !locked,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptStringAsync: async data => Buffer.from(data),
      decryptStringAsync: async data => ({ result: data.toString() }),
    });
    const [{ url }] = await once(sidecar, 'message');
    const api = (route: string, method = 'GET', body?: object) => fetch(url + '/api/' + route, {
      method, headers: { Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal((await api('providers')).status, 200);
    const encrypted = JSON.parse(await readFile(file, 'utf8')).providers;
    assert.ok(encrypted[0].encryptedApiKey && !encrypted[0].apiKey);
    const status = { name: 'opentv_account_status' };
    const offline = async (client: InstanceType<typeof Client>) => {
      const reply = await client.callTool(status);
      assert.equal(reply.isError, true);
      assert.match(JSON.stringify(reply.content), /Open OpenDesign TV.*reconnect/);
    };
    await offline(before);
    const client = await connect();
    assert.deepEqual((await client.callTool(status)).structuredContent, { signedIn: false, pending: false, mode: 'byok' });
    const login = new Promise<void>(resolve => sidecar.on('message', message => {
      if (message === 'signed-in') resolve();
    }));
    sidecar.send('login');
    await login;
    const result = await client.callTool(status);
    assert.deepEqual(result.structuredContent, { signedIn: true, pending: false, mode: 'hybrid' });
    assert.doesNotMatch(JSON.stringify(result), /fixture-|encrypted/);
    await offline(await connect({ OPENTV_API_ENV: 'test' }));
    await offline(await connect({ OPENTV_PROJECTS_DIR: path.join(dir, 'other') }));

    locked = true;
    assert.match(JSON.stringify((await client.callTool(status)).content), /GNOME Keyring/);
    const providers = await (await api('providers')).json();
    assert.equal(providers.providers.find((p: { id: string }) => p.id === provider.id).credentialError, 'KEYCHAIN_UNAVAILABLE');
    assert.doesNotMatch(JSON.stringify(providers), /fixture-byok|encryptedApiKey/);
    const account = (await (await api('account/status')).json()).account;
    assert.equal(account.credentialError, 'KEYCHAIN_UNAVAILABLE');
    assert.equal(account.signedIn, false);
    assert.match(account.error, /GNOME Keyring/);
    const models = await (await api('models?providerId=private-stub')).json();
    const cloud = await (await api('models?providerId=opendesign-account')).json();
    assert.equal(cloud.warnings[0].code, 'KEYCHAIN_UNAVAILABLE');
    assert.deepEqual(models.models, []);
    assert.equal(models.warnings[0].code, 'KEYCHAIN_UNAVAILABLE');
    const save = await api('providers', 'POST', { ...provider, apiKey: 'new-fixture' });
    assert.equal(save.status, 503);
    assert.equal((await save.json()).code, 'KEYCHAIN_UNAVAILABLE');
    assert.equal((await api('settings', 'PATCH', { locale: 'en-US' })).status, 200);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).providers, encrypted);
    assert.equal((await api('account/logout', 'POST', {})).status, 200);
    const accountFile = path.join(home, 'prod', 'desktop-account', 'config.json');
    assert.deepEqual(JSON.parse(await readFile(accountFile, 'utf8')), { signedOut: true });
    await rm(accountFile);
    await preparePrivateDirectory(env.AMR_HOME);
    const shared = path.join(env.AMR_HOME, 'config.json');
    const legacy = JSON.stringify({ profiles: { prod: { controlKey: 'shared-fixture' } } });
    await writeFile(shared, legacy);
    assert.equal((await (await api('account/status')).json()).account.credentialError, 'KEYCHAIN_UNAVAILABLE');
    assert.equal(await readFile(shared, 'utf8'), legacy);
    assert.equal((await api('account/logout', 'POST', {})).status, 200);
    locked = false;
    assert.deepEqual((await client.callTool(status)).structuredContent, { signedIn: false, pending: false, mode: 'byok' });
    await writeFile(accountFile, '{broken');
    assert.equal((await api('account/logout', 'POST', {})).status, 200);
    const exited = once(sidecar, 'exit');
    sidecar.send('close');
    assert.equal((await exited)[0], 0);
    await assert.rejects(client.callTool(status), /Open OpenDesign TV.*reconnect/);
    await offline(await connect());
    const independent = await connect({ OPENTV_CONFIG_PATH: path.join(dir, 'standalone.json'), AMR_HOME: path.join(dir, 'independent') });
    assert.deepEqual((await independent.callTool(status)).structuredContent, { signedIn: false, pending: false, mode: 'none' });
  });
