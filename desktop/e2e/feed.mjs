import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { parse } from 'yaml';

export async function digest(path, algorithm, encoding) {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest(encoding);
}

export function versionParts(version) {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  return version.split('.').map(Number);
}

export async function serveUpdate(directory, previous, { platform = process.platform, arch = process.arch, oldDirectory } = {}) {
  const windows = platform === 'win32';
  const manifest = windows ? 'latest.yml' : 'latest-mac.yml';
  const { version, files } = parse(await readFile(join(directory, manifest), 'utf8'));
  const old = versionParts(previous);
  const delta = versionParts(version).map((v, i) => v - old[i]);
  assert.ok(delta.find(Boolean) > 0, 'Candidate must be newer than the installed release');
  const suffix = windows ? 'win-x64-setup.exe' : 'mac-' + arch + '.zip';
  const name = v => 'OpenDesign-TV-' + v + '-' + suffix;
  const url = version + '/' + name(version);
  const file = files.find(f => f.url === name(version) || f.url === url);
  assert.ok(file, 'Missing update file in ' + manifest);
  const payload = join(directory, name(version));
  const { size } = await stat(payload);
  assert.equal(size, file.size);
  const sha512 = await digest(payload, 'sha512', 'base64');
  assert.equal(sha512, file.sha512);
  const routes = new Map([['/' + url, payload], ['/' + url + '.blockmap', payload + '.blockmap']]);
  assert.ok((await stat(payload + '.blockmap')).size);
  if (oldDirectory) {
    const oldMap = join(oldDirectory, name(previous) + '.blockmap');
    if (existsSync(oldMap)) routes.set('/' + previous + '/' + basename(oldMap), oldMap);
  }
  const body = JSON.stringify({ version, files: [{ url, size, sha512 }], path: url, sha512 });
  const stats = { manifests: 0, ranges: 0, full: 0, maps: 0 };
  let offline = false;
  const server = createServer(async (req, res) => {
    try {
      const path = req.url.split('?')[0];
      if (req.method !== 'GET') return res.writeHead(405).end();
      if (offline) return res.writeHead(503).end();
      if (path === '/' + manifest) {
        stats.manifests++;
        return res.writeHead(200, { 'Cache-Control': 'no-store' }).end(body);
      }
      const target = routes.get(path);
      if (!target) return res.writeHead(404).end();
      const length = (await stat(target)).size;
      const range = req.headers.range;
      let start = 0, end = length - 1;
      if (range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(range);
        if (!match || +match[1] >= length || (match[2] && +match[2] < +match[1])) return res.writeHead(416).end();
        start = +match[1];
        if (match[2]) end = Math.min(end, +match[2]);
        res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + length);
      }
      if (target !== payload) stats.maps++;
      else if (range) stats.ranges++;
      else stats.full++;
      res.writeHead(range ? 206 : 200, { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
      createReadStream(target, { start, end }).on('error', () => res.destroy()).pipe(res);
    } catch { res.destroy(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    version, stats, url: 'http://127.0.0.1:' + server.address().port + '/',
    setOffline(value) { offline = value; },
    close() { server.close(); server.closeAllConnections(); },
  };
}
