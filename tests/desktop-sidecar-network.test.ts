import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { endpoints } from '../shared/api-environment.ts';
import { mergeProxyAwareEnv, parseMacosScutilProxyOutput, parseWindowsInternetSettingsProxyOutput } from '../desktop/src/proxy-env.ts';
import { checkServerHealth, sidecarNetworkEnv } from '../desktop/src/sidecar-network.ts';
import { DesktopSidecarManager } from '../desktop/src/sidecar.ts';

const run = promisify(execFile);
const cleanEnv = {
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
  ELECTRON_RUN_AS_NODE: '1',
};
const noSettings = async () => ({});

async function listen(t: TestContext, server: http.Server | https.Server) {
  server.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return '127.0.0.1:' + address.port;
}

test('managed sidecar receives the PAC result before Node starts and bypasses loopback', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-network-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'server'));
  await writeFile(path.join(root, 'server', 'index.mjs'), `
    import http from 'node:http';
    const { HOST, PORT, NODE_USE_ENV_PROXY, NODE_USE_SYSTEM_CA, HTTPS_PROXY, NO_PROXY } = process.env;
    http.createServer((req, res) => res.end(JSON.stringify({
      ok: true, pid: process.pid, NODE_USE_ENV_PROXY, NODE_USE_SYSTEM_CA, HTTPS_PROXY, NO_PROXY,
    }))).listen(+PORT, HOST, () => process.send({ type: 'opentv:ready', url: 'http://' + HOST + ':' + PORT }));
    process.on('message', () => process.exit(0));
  `);
  const original = process.env;
  process.env = { ...cleanEnv, NO_PROXY: 'internal.test' };
  t.after(() => { process.env = original; });
  const manager = new DesktopSidecarManager({
    appRoot: root, projectsDir: root, preferredPort: 0, packaged: true,
    resolveProxy: async () => 'PROXY 127.0.0.1:7890; DIRECT',
  });
  t.after(() => manager.stop());
  const { apiOrigin } = await manager.start();
  assert.equal(await manager.healthy(), true);
  const env = await (await fetch(apiOrigin)).json();
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:7890');
  assert.equal(env.NODE_USE_ENV_PROXY, '1');
  assert.equal(env.NODE_USE_SYSTEM_CA, '1');
  for (const host of ['internal.test', 'localhost', '127.0.0.1', '[::1]']) {
    assert.ok(env.NO_PROXY.split(',').includes(host));
  }
});

test('managed probes reject a bad identity, malformed body or failed response on the preferred port', async t => {
  let body = 'other process';
  let status = 200;
  const address = await listen(t, http.createServer((_req, res) => res.writeHead(status).end(body)));
  const origin = 'http://' + address;
  assert.equal(await checkServerHealth(origin), true);
  for (body of ['not JSON', '{}', '{"ok":false,"pid":123}', '{"ok":true,"pid":456}', ' '.repeat(65536) + '{"ok":true,"pid":123}']) {
    assert.equal(await checkServerHealth(origin, 123), false);
  }
  body = '{"ok":true,"pid":123}';
  status = 503;
  assert.equal(await checkServerHealth(origin, 123), false);
  status = 200;
  assert.equal(await checkServerHealth(origin, 123), true);
});

test('fixed proxy fallback preserves system exceptions and explicit shell overrides', async () => {
  const mac = parseMacosScutilProxyOutput(`
    HTTPEnable : 1
    HTTPProxy : 127.0.0.1
    HTTPPort : 7890
    HTTPSEnable : 1
    HTTPSProxy : ::1
    HTTPSPort : 8888
    ExceptionsList : <array> {
      0 : *.corp.test
    }
  `);
  const env = await sidecarNetworkEnv({
    HTTP_PROXY: 'http://old:9000', http_proxy: 'http://override:9001',
    NO_PROXY: 'lan.test', no_proxy: 'dev.test', NODE_EXTRA_CA_CERTS: '/custom/roots.pem',
  }, async () => { throw new Error('unavailable'); }, async () => mac);
  assert.equal(mac.HTTP_PROXY, 'http://127.0.0.1:7890');
  assert.equal(env.HTTP_PROXY, 'http://override:9001');
  assert.equal(env.HTTPS_PROXY, 'http://[::1]:8888');
  assert.equal(env.NODE_EXTRA_CA_CERTS, '/custom/roots.pem');
  assert.equal(env.NO_PROXY, 'localhost,127.0.0.1,[::1],::1,.corp.test,lan.test,dev.test');
  const win = parseWindowsInternetSettingsProxyOutput(`
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    http=proxy:3128;https=proxy:3129
    ProxyOverride  REG_SZ    *.corp.test;<local>
  `);
  const normalized = mergeProxyAwareEnv('win32', win);
  assert.equal(normalized.HTTP_PROXY, 'http://proxy:3128');
  assert.equal(normalized.HTTPS_PROXY, 'http://proxy:3129');
  assert.equal(normalized.http_proxy, undefined);
  assert.ok(normalized.NO_PROXY?.includes('.corp.test'));
  assert.equal(mergeProxyAwareEnv('linux', { no_proxy: '*' }).NO_PROXY, '*');
});

test('PAC respects order and protocol, DIRECT supersedes manual settings and timeouts fall back', async () => {
  const fixed = async () => ({ HTTPS_PROXY: 'http://proxy:1234' });
  const env = await sidecarNetworkEnv({}, async url => url === endpoints.api
    ? 'SOCKS5 unsupported:1080; HTTPS secure:8443; DIRECT' : 'PROXY plain:3128', fixed);
  assert.equal(env.HTTPS_PROXY, 'https://secure:8443');
  assert.equal(env.HTTP_PROXY, 'http://plain:3128');
  const direct = await sidecarNetworkEnv({}, async () => 'DIRECT; PROXY ignored:5678', fixed);
  assert.equal(direct.HTTPS_PROXY, undefined);
  assert.equal(direct.HTTP_PROXY, undefined);
  assert.equal(direct.NO_PROXY, 'localhost,127.0.0.1,[::1],::1');
  assert.equal(direct.NODE_USE_SYSTEM_CA, '1');
  const stalled = await sidecarNetworkEnv({}, () => new Promise(() => {}), fixed, 10);
  assert.equal(stalled.HTTPS_PROXY, 'http://proxy:1234');
  const invalid = await sidecarNetworkEnv({}, async () => 'PROXY broken:99999; SOCKS5 unsupported:1080', noSettings);
  assert.equal(invalid.HTTPS_PROXY, undefined);
  const broken = await sidecarNetworkEnv({ HTTP_PROXY: 'http://broken:99999', HTTPS_PROXY: 'socks5://proxy:1080' }, undefined, noSettings);
  assert.equal(broken.http_proxy, undefined);
  assert.equal(broken.HTTPS_PROXY, undefined);
});

test('opt-outs skip discovery and retain explicit proxy and extra roots', async () => {
  let probes = 0;
  const env = await sidecarNetworkEnv({
    OPENTV_NO_SYSTEM_PROXY: '1', OPENTV_NO_SYSTEM_CA: '1', NODE_USE_SYSTEM_CA: '1',
    https_proxy: 'http://manual:8080', NODE_EXTRA_CA_CERTS: 'private.pem',
  }, async () => { probes++; return 'DIRECT'; }, async () => { probes++; return {}; });
  assert.equal(probes, 0);
  assert.equal(env.HTTPS_PROXY, 'http://manual:8080');
  assert.equal(env.NODE_USE_SYSTEM_CA, '0');
  assert.equal(env.NODE_EXTRA_CA_CERTS, 'private.pem');
});

test('Node sends external fetch through the proxy while loopback and parent health stay direct', {
  skip: !process.allowedNodeEnvironmentFlags.has('--use-env-proxy'),
}, async t => {
  const connections: string[] = [];
  const proxy = http.createServer();
  proxy.on('connect', (req, socket) => {
    connections.push(req.url!);
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  const address = await listen(t, proxy);
  const local = await listen(t, http.createServer((req, res) => {
    res.end(req.url === '/api/health?media=0' ? JSON.stringify({ ok: true, pid: 123 }) : 'local');
  }));
  const env = await sidecarNetworkEnv(cleanEnv, async () => 'PROXY ' + address, noSettings);
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', `
    await fetch('https://proxy-check.invalid/').catch(() => {});
    console.log(await (await fetch('http://${local}')).text());
  `], { env, timeout: 10000 });
  assert.equal(stdout.trim(), 'local');
  const module = new URL('../desktop/src/sidecar-network.ts', import.meta.url);
  const health = await run(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `
    import { checkServerHealth } from '${module.href}';
    const origin = 'http://${local}';
    console.log(await checkServerHealth(origin), await checkServerHealth(origin, 123), await checkServerHealth(origin, 456));
  `], { env: { ...env, NO_PROXY: '', no_proxy: '' }, timeout: 10000 });
  assert.equal(health.stdout.trim(), 'true true false');
  assert.deepEqual(connections, ['proxy-check.invalid:443']);
});

test('a temporary enterprise root is trusted only when system CA loading is enabled', {
  skip: process.platform !== 'linux' || !process.allowedNodeEnvironmentFlags.has('--use-system-ca'),
}, async t => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'opentv-ca-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const openssl = (...args: string[]) => run('openssl', args, { cwd });
  await openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=Test root', '-keyout', 'root.key', '-out', 'root.pem');
  await openssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost',
    '-keyout', 'server.key', '-out', 'server.csr');
  await writeFile(path.join(cwd, 'extensions'), 'subjectAltName=IP:127.0.0.1\n');
  await openssl('x509', '-req', '-in', 'server.csr', '-CA', 'root.pem', '-CAkey', 'root.key',
    '-CAcreateserial', '-days', '1', '-extfile', 'extensions', '-out', 'server.pem');
  const local = await listen(t, https.createServer({
    key: await readFile(path.join(cwd, 'server.key')), cert: await readFile(path.join(cwd, 'server.pem')),
  }, (_req, res) => res.end('trusted')));
  for (const disabled of ['1', '0']) {
    const env = await sidecarNetworkEnv({
      ...cleanEnv, SSL_CERT_FILE: path.join(cwd, 'root.pem'), OPENTV_NO_SYSTEM_CA: disabled,
    }, undefined, noSettings);
    const { stdout } = await run(process.execPath, ['--input-type=module', '-e', `
      try { console.log(await (await fetch('https://${local}')).text()); }
      catch (error) { console.log(error.cause.code); }
    `], { env, timeout: 10000 });
    assert.equal(stdout.trim(), disabled === '1' ? 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' : 'trusted');
  }
});
