import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { digest, serveUpdate } from './feed.mjs';

for (const [platform, manifest, suffix] of [
  ['win32', 'latest.yml', 'win-x64-setup.exe'],
  ['darwin', 'latest-mac.yml', 'mac-arm64.zip'],
]) {
  test(platform + ' fixture validates the candidate and only serves declared files on loopback', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'desktop-feed-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const name = 'OpenDesign-TV-0.2.10-' + suffix;
    const path = join(dir, name);
    await writeFile(path, '0123456789');
    await writeFile(path + '.blockmap', 'map');
    const metadata = { version: '0.2.10', files: [{ url: name, sha512: await digest(path, 'sha512', 'base64'), size: 10 }] };
    await writeFile(join(dir, manifest), JSON.stringify(metadata));
    const options = { platform, arch: 'arm64' };
    for (const previous of ['0.2.10', '0.3.0', 'bad']) await assert.rejects(serveUpdate(dir, previous, options));
    const feed = await serveUpdate(dir, '0.2.9', options);
    t.after(() => feed.close());
    assert.equal(new URL(feed.url).hostname, '127.0.0.1');
    feed.setOffline(true);
    assert.equal((await fetch(feed.url + manifest)).status, 503);
    feed.setOffline(false);
    const info = await (await fetch(feed.url + manifest + '?noCache=1')).json();
    assert.equal(info.files[0].url, '0.2.10/' + name);
    const payload = feed.url + info.files[0].url;
    assert.equal(await (await fetch(payload + '.blockmap')).text(), 'map');
    assert.equal(await (await fetch(payload)).text(), '0123456789');
    const range = await fetch(payload, { headers: { Range: 'bytes=2-4' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), 'bytes 2-4/10');
    assert.equal(await range.text(), '234');
    assert.equal((await fetch(payload, { headers: { Range: 'bytes=20-' } })).status, 416);
    assert.equal((await fetch(feed.url + name)).status, 404);
    assert.equal((await fetch(payload, { method: 'POST' })).status, 405);
    assert.deepEqual(feed.stats, { manifests: 1, ranges: 1, full: 1, maps: 1 });
    await writeFile(path, '9876543210');
    await assert.rejects(serveUpdate(dir, '0.2.9', options));
    metadata.files[0].url = 'https://example.invalid/' + name;
    await writeFile(join(dir, manifest), JSON.stringify(metadata));
    await assert.rejects(serveUpdate(dir, '0.2.9', options), /Missing update file/);
  });
}
