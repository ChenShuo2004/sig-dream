import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { downloadVideoContent, isActiveVideoTaskStatus, mediaPollDelay, submitImageWithRecovery } from '../server/providers/media-recovery.ts';

async function local(handler: RequestListener, run: (url: string) => Promise<void>) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    await run('http://127.0.0.1:' + address.port + '/content');
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

test('stalled response body with an active workflow signal recovers only by GET', async () => {
  const calls: string[] = [];
  await local((req, res) => {
    calls.push(req.method + ' ' + req.url);
    if (calls.length === 1) res.write('partial');
    else res.end('whole video');
  }, async url => {
    const signal = new AbortController().signal;
    const result = await downloadVideoContent(url, {}, signal, undefined, 250);
    assert.equal(result.toString(), 'whole video');
    assert.deepEqual(calls, ['GET /content', 'GET /content']);
  });
});

test('stop cancels the pending download without another GET', async () => {
  let calls = 0;
  const ctrl = new AbortController();
  await local((_, res) => {
    calls++;
    res.write('partial');
    ctrl.abort();
  }, async url => {
    await assert.rejects(downloadVideoContent(url, {}, ctrl.signal), { name: 'AbortError' });
    assert.equal(calls, 1);
  });
});

for (const [status, tries] of [[403, 1], [500, 2]]) {
  test('bounded content recovery on HTTP ' + status, async () => {
    let calls = 0;
    await local((_, res) => {
      calls++;
      res.writeHead(status).end();
    }, async url => {
      await assert.rejects(downloadVideoContent(url, {}), new RegExp('HTTP ' + status));
      assert.equal(calls, tries);
    });
  });
}

const refusal = { error: 'service_unavailable', message: '[code=service_unavailable] membership entitlement is temporarily unavailable' };
const headers = { 'Idempotency-Key': 'same-order' };
test('temporary entitlement failure rechecks the account and reuses the same image request once', async () => {
  let checks = 0;
  const seen: unknown[] = [];
  await local(async (req, res) => {
    let payload = '';
    for await (const part of req) payload += part;
    seen.push([req.headers['idempotency-key'], payload]);
    if (seen.length === 1) res.writeHead(503).end(JSON.stringify(refusal));
    else res.end('{"task_id":"one"}');
  }, async url => {
    const response = await submitImageWithRecovery(url, headers, '{}', async () => { checks++; });
    assert.deepEqual(await response.json(), { task_id: 'one' });
    assert.deepEqual(seen, [['same-order', '{}'], ['same-order', '{}']]);
    assert.equal(checks, 2);
  });
});

test('no image replay for billing, ambiguous failures, or responses with task IDs', async () => {
  for (const [status, body] of [[402, refusal], [503, {}], [503, { ...refusal, task_id: 'existing' }]] as const) {
    let calls = 0;
    await local((_, res) => {
      calls++;
      res.writeHead(status).end(JSON.stringify(body));
    }, async url => {
      const response = await submitImageWithRecovery(url, headers, '{}', async () => {});
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), body);
      assert.equal(calls, 1);
    });
  }
});

test('an account change during backoff prevents a second image submission', async () => {
  let calls = 0;
  let checked = false;
  await local((_, res) => {
    calls++;
    res.writeHead(503).end(JSON.stringify(refusal));
  }, async url => {
    await assert.rejects(submitImageWithRecovery(url, headers, '{}', async () => {
      if (checked) throw new Error('account changed');
      checked = true;
    }), /account changed/);
    assert.equal(calls, 1);
  });
});

test('slow video generation keeps polling the same live order at a lower rate with a hard limit', () => {
  const minute = 60_000;
  const timeout = 10 * minute;
  assert.equal(mediaPollDelay(timeout - 1, timeout), 2500);
  assert.equal(mediaPollDelay(timeout, timeout), 0);
  assert.equal(mediaPollDelay(15 * minute, timeout, 15 * minute - 2500), 15_000);
  assert.equal(mediaPollDelay(15 * minute, timeout, 13 * minute), 0);
  assert.equal(mediaPollDelay(30 * minute, timeout, 30 * minute - 1000), 0);
  assert.equal(mediaPollDelay(3 * minute, 3 * minute), 0);
  for (const active of ['running', 'processing', 'downloading', 'uploading', 'PROCESSING']) {
    assert.equal(isActiveVideoTaskStatus(active), true);
  }
  for (const inactive of ['queued', 'pending', 'submitted', 'failed', undefined]) {
    assert.equal(isActiveVideoTaskStatus(inactive), false);
  }
});
