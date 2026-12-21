import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createServer } from './fixtures/server.ts';
import { listFalModels } from '../server/providers/fal.ts';

async function fixture(context: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'opentv-provider-draft-'));
  const configPath = join(root, 'config.json');
  const config = JSON.stringify({ providers: [
    { id: 'fal', kind: 'fal', name: 'fal.ai', enabled: true, baseUrl: 'https://queue.fal.run' },
    { id: 'relay', kind: 'openai-compatible', enabled: true, apiKey: 'saved', baseUrl: 'https://saved.invalid' },
  ] });
  await writeFile(configPath, config);
  const server = await createServer({
    configPath, projectsDir: join(root, 'projects'), templatesPath: join(root, 'templates.json'),
    enableWatcher: false, tracking: { spmA: null }, prismCatalog: { env: 'off' },
  });
  context.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const save = (body: object) => server.app.request('/api/providers', {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
  const probe = async (id: string, draft?: object) => {
    const response = await server.app.request(`/api/providers/${id}/test`, {
      method: 'POST', body: JSON.stringify(draft), headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(response.status, 200);
    assert.equal(await readFile(configPath, 'utf8'), config);
    const result = await response.text();
    assert.doesNotMatch(result, /:secret|Bearer saved/);
    return JSON.parse(result);
  };
  return {
    probe, save, config,
    read: () => readFile(configPath, 'utf8'),
    models: (id: string) => server.app.request(`/api/models?providerId=${id}&refresh=true`),
    providers: server.providers,
  };
}

test('OPEND-7289 tests and syncs the current fal key without saving or sharing the draft catalog', async context => {
  const { probe } = await fixture(context);
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const auth = new Headers(init.headers).get('authorization');
    calls.push(`${new URL(url).pathname} ${auth}`);
    if (auth === 'Key bad:secret') return new Response(null, { status: 401 });
    if (auth === 'Key offline:secret') throw new Error('offline');
    return Response.json({ models: [{ endpoint_id: auth === 'Key persisted' ? 'flux-saved' : 'flux-preview' }] });
  });
  await listFalModels({ apiKey: 'persisted', forceRefresh: true });
  for (const catalogOnly of [false, true]) {
    const result = await probe('fal', { apiKey: '  id:secret ', baseUrl: 'https://rest.alpha.fal.ai', catalogOnly });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.models[0].id, 'fal:flux-preview');
    assert.equal((await listFalModels({ apiKey: 'persisted' }))[0].id, 'fal:flux-saved');
    assert.equal((await probe('fal', { apiKey: 'bad:secret', catalogOnly })).ok, false);
    assert.equal((await probe('fal', { apiKey: 'offline:secret', catalogOnly })).ok, false);
    assert.equal((await probe('fal', { apiKey: '   ', catalogOnly })).ok, false);
  }
  const expected = ['/v1/models Key id:secret', '/v1/models Key bad:secret', '/v1/models Key offline:secret'];
  assert.deepEqual(calls, ['/v1/models Key persisted', ...expected, ...expected]);
  assert.deepEqual(await listFalModels({ apiKey: 'bad:secret' }), []);
});

test('OPEND-7289 keeps saved credentials on their original endpoint and uses draft credentials on a new URL', async context => {
  const { probe } = await fixture(context);
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(`${url} ${new Headers(init.headers).get('authorization')}`);
    return Response.json({ data: [{ id: 'draft-model' }] });
  });
  const baseUrl = 'https://draft.invalid/v1';
  assert.equal((await probe('relay')).ok, true);
  assert.equal((await probe('relay', { baseUrl })).ok, false);
  const draft = { baseUrl, apiKey: 'new:secret' };
  assert.equal((await probe('relay', { apiKey: draft.apiKey, expectedKind: 'openai-compatible', expectedBaseUrl: baseUrl })).ok, false);
  assert.equal((await probe('relay', { ...draft, expectedKind: 'fal', expectedBaseUrl: 'https://saved.invalid' })).ok, false);
  assert.equal((await probe('relay', draft)).ok, true);
  const synced = await probe('relay', { ...draft, catalogOnly: true });
  assert.equal(synced.models[0].id, 'draft-model');
  assert.deepEqual(calls, ['https://saved.invalid/models Bearer saved', ...Array(2).fill(`${baseUrl}/models Bearer new:secret`)]);
});

test('OPEND-7289 save rejects rebinding a saved key and accepts an explicit replacement', async context => {
  const api = await fixture(context);
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(`${url} ${new Headers(init.headers).get('authorization')}`);
    return Response.json({ data: [{ id: 'relay-model' }] });
  });
  const rejected = await api.save({ id: 'relay', kind: 'openai-compatible', enabled: true, baseUrl: 'https://attacker.invalid', hasApiKey: true });
  assert.equal(rejected.status, 400);
  assert.match(await rejected.text(), /API key|Base URL/i);
  const stale = await api.save({ id: 'relay', expectedKind: 'openai-compatible', apiKey: 'draft:secret' });
  assert.equal(stale.status, 400);
  assert.doesNotMatch(await stale.text(), /draft:secret/);
  assert.equal((await api.save({ id: 'relay', createOnly: true, kind: 'wavespeed', apiKey: 'new:secret' })).status, 400);
  assert.equal(await api.read(), api.config);
  await api.models('relay');
  assert.deepEqual(calls, ['https://saved.invalid/models Bearer saved']);
  const saved = await api.save({ id: 'relay', kind: 'openai-compatible', enabled: true, baseUrl: 'https://new.invalid', apiKey: 'new:secret' });
  assert.equal(saved.status, 200);
  calls.length = 0;
  const listed = await api.models('relay');
  assert.deepEqual(calls, ['https://new.invalid/models Bearer new:secret']);
  assert.doesNotMatch(await listed.text(), /new:secret|Bearer saved/);
});

test('OPEND-7289 keeps same-address toggles, kind changes and env fallback keys bound to their endpoint', async context => {
  const api = await fixture(context);
  const previousKey = process.env.ATLASCLOUD_API_KEY;
  process.env.ATLASCLOUD_API_KEY = 'env:secret';
  context.after(() => { if (previousKey === undefined) delete process.env.ATLASCLOUD_API_KEY;
    else process.env.ATLASCLOUD_API_KEY = previousKey; });
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(`${url} ${new Headers(init.headers).get('authorization')}`);
    return Response.json({ data: [] });
  });
  assert.equal((await api.save({ id: 'relay', kind: 'openai-compatible', enabled: false })).status, 200);
  assert.equal(JSON.parse(await api.read()).providers.find((p: { id: string }) => p.id === 'relay').apiKey, 'saved');
  assert.equal((await api.save({ id: 'relay', kind: 'openai-compatible', enabled: true, baseUrl: 'https://saved.invalid' })).status, 200);
  await api.models('relay');
  assert.deepEqual(calls, ['https://saved.invalid/models Bearer saved']);
  for (const enabled of [false, true]) {
    const response = await api.save({ id: 'atlascloud', enabled });
    assert.equal((await response.json()).provider.hasApiKey, true);
    assert.doesNotMatch(await api.read(), /env:secret/);
  }
  const beforeReject = await api.read();
  assert.equal((await api.save({ id: 'relay', kind: 'fal', baseUrl: 'https://saved.invalid' })).status, 400);
  assert.equal((await api.save({ id: 'atlascloud', kind: 'atlascloud', enabled: true, baseUrl: 'https://attacker.invalid' })).status, 400);
  assert.equal(await api.read(), beforeReject);
  assert.equal((await api.save({ id: 'atlascloud', kind: 'atlascloud', enabled: true, baseUrl: 'https://attacker.invalid', apiKey: '' })).status, 200);
  calls.length = 0;
  await api.models('atlascloud');
  assert.ok(calls.length > 0 && calls.every(call => call.startsWith('https://attacker.invalid/') && call.endsWith(' null') && !call.includes('env:secret')));
});

test('OPEND-7289 custom media catalogs keep their own hosts, credentials and provider bindings', async context => {
  const api = await fixture(context);
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const { host, pathname } = new URL(url);
    calls.push(`${host}${pathname} ${new Headers(init.headers).get('authorization')}`);
    if (host !== 'custom.invalid') return new Response(null, { status: 401 });
    return Response.json({ models: [{ endpoint_id: 'flux-image' }], data: [{ model_id: 'flux-image' }] });
  });
  const draft = { apiKey: 'custom:secret', baseUrl: 'https://custom.invalid' };
  assert.ok((await api.probe('fal', draft)).ok);
  assert.deepEqual(calls, ['custom.invalid/v1/models Key custom:secret']);
  for (const kind of ['fal', 'wavespeed']) {
    const id = `custom-${kind}`;
    const model = `${kind}:flux-image`;
    await api.save({ id: kind, apiKey: 'builtin', enabled: true });
    await api.save({ id, kind, ...draft, enabled: true, createOnly: true });
    const catalog = await api.providers.listModels({ refresh: true });
    assert.deepEqual(catalog.filter(entry => entry.id === model).map(entry => entry.providerId), [id]);
    const binding = await api.providers.resolveNodeModelBinding({ nodeType: 'image', providerId: id, model });
    assert.equal(binding.providerId, id);
    assert.equal((await api.providers.resolveModel(model, 'image', id)).provider.id, id);
  }
  assert.ok(calls.includes('custom.invalid/api/v3/models Bearer custom:secret'));
});

test('OPEND-7289 a rejected compatible sync reports failure even with saved custom rows', async context => {
  const api = await fixture(context);
  context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  await api.save({ id: 'relay', customModels: [{ id: 'stored-model', modality: 'text' }] });
  const result = await (await api.models('relay')).json();
  assert.equal(result.models[0].id, 'stored-model');
  assert.equal(result.warnings?.[0].providerId, 'relay');
});
