import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { generateOpenAiRelayVideo } from '../server/providers/compatible.ts';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';

const execFileAsync = promisify(execFile);

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function makeTinyMp4(): Promise<Buffer> {
  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) {
    return Buffer.from('00000018667479706d703432', 'hex');
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sig-dream-relay-mp4-'));
  const out = path.join(dir, 'tiny.mp4');
  try {
    await execFileAsync(ffmpeg, [
      '-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
    ], { timeout: 15_000 });
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('漫小白 (OpenPix) 多图参考走分块上传 + JSON 统一接口且按能力表夹紧规格', async (t) => {
  const mp4 = await makeTinyMp4();
  const seen: {
    uploadInits: Array<Record<string, unknown>>;
    uploadPuts: string[];
    submitContentType?: string;
    submitBody?: Record<string, unknown>;
    contentAuthHeader?: string;
  } = { uploadInits: [], uploadPuts: [] };

  let uploadSeq = 0;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks);

    if (req.method === 'GET' && url.pathname === '/v1/videos/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [{
          id: 'seedance-2.0-fast-line-a',
          durations: [5, 6, 7, 8, 9, 10],
          resolutions: ['480p', '720p'],
          aspect_ratios: ['16:9', '9:16', '21:9'],
          generate_audio: [true, false],
          media: { first_frame: true, last_frame: true, reference_image: { min: 1, max: 9 } },
        }],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/video-uploads') {
      const body = JSON.parse(raw.toString('utf8'));
      seen.uploadInits.push(body);
      const id = `up_${++uploadSeq}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id, offset: 0, chunk_bytes: 1024 * 1024 }));
      return;
    }

    if (req.method === 'PUT' && url.pathname.startsWith('/v1/video-uploads/')) {
      seen.uploadPuts.push(url.pathname);
      const id = url.pathname.split('/')[3];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url: `https://openpix.cc/v2/video-inputs/${id}` }));
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/v1/videos/requests/')) {
      seen.submitContentType = req.headers['content-type'];
      seen.submitBody = JSON.parse(raw.toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ remote_id: 'task_mxb_001', state: 'accepted' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/videos/task_mxb_001') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'task_mxb_001', status: 'completed' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/videos/task_mxb_001/content') {
      seen.contentAuthHeader = req.headers.authorization;
      res.writeHead(200, { 'Content-Type': 'video/mp4' });
      res.end(mp4);
      return;
    }

    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = (server.address() as { port: number }).port;

  const result = await generateOpenAiRelayVideo({
    providerId: 'manxiaobai',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKey: 'sk-mxb-test',
    model: 'seedance-2.0-fast-line-a',
    mode: 'reference-to-video',
    prompt: '测试多图参考',
    referenceImages: [TINY_PNG_DATA_URL, TINY_PNG_DATA_URL],
    duration: 4,
    resolution: '1080p',
    aspectRatio: '21:9',
  });

  assert.equal(result.predictionId, 'task_mxb_001');
  assert.equal(result.outputs.length, 1);
  assert.equal(seen.uploadInits.length, 2);
  assert.equal(seen.uploadPuts.length, 2);
  assert.match(seen.submitContentType || '', /application\/json/i);
  assert.equal(seen.submitBody?.model, 'seedance-2.0-fast-line-a');
  assert.equal(seen.submitBody?.duration, 5);
  assert.equal(seen.submitBody?.resolution, '720p');
  assert.equal(seen.submitBody?.aspect_ratio, '21:9');
  assert.deepEqual(seen.submitBody?.media, [
    { role: 'reference_image', url: 'https://openpix.cc/v2/video-inputs/up_1' },
    { role: 'reference_image', url: 'https://openpix.cc/v2/video-inputs/up_2' },
  ]);
  assert.equal(seen.contentAuthHeader, 'Bearer sk-mxb-test');
});

test('洋葱创作 (OnionCreate) 多图参考走 /v1/assets + /v1/videos JSON (model_id + asset_ids)', async (t) => {
  const mp4 = await makeTinyMp4();
  let assetSeq = 0;
  let assetUploads = 0;
  let submitContentType = '';
  let submitBody: Record<string, unknown> | undefined;
  let idempotencyKey = '';

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks);

    if (req.method === 'GET' && url.pathname === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [{
          id: 'seedance-2.5-official-1080p',
          allowed_durations: [5, 10],
          allowed_ratios: ['16:9', '21:9'],
          resolutions: ['1080p'],
          max_images: 9,
        }],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/assets') {
      assetUploads += 1;
      assert.match(req.headers['content-type'] || '', /multipart\/form-data/i);
      assert.ok(raw.toString('latin1').includes('name="file"'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { id: `asset_${++assetSeq}` } }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/videos') {
      submitContentType = req.headers['content-type'] || '';
      idempotencyKey = String(req.headers['idempotency-key'] || '');
      submitBody = JSON.parse(raw.toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { id: 'onion_task_1', logical_task_id: submitBody?.logical_task_id } }));
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/v1/videos/') && !url.pathname.endsWith('/content')) {
      res.writeHead(404).end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/tasks') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [{
          id: 'onion_task_1',
          logical_task_id: submitBody?.logical_task_id,
          status: 'succeeded',
          has_video: true,
        }],
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/videos/onion_task_1/content') {
      res.writeHead(200, { 'Content-Type': 'video/mp4' });
      res.end(mp4);
      return;
    }

    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = (server.address() as { port: number }).port;

  const result = await generateOpenAiRelayVideo({
    providerId: 'onioncreate',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKey: 'sk-onion-test',
    model: 'seedance-2.5-official-1080p',
    mode: 'reference-to-video',
    prompt: '洋葱测试多图参考',
    referenceImages: [TINY_PNG_DATA_URL, TINY_PNG_DATA_URL, TINY_PNG_DATA_URL],
    duration: 5,
    resolution: '1080p',
    aspectRatio: '21:9',
  });

  assert.equal(result.predictionId, 'onion_task_1');
  assert.equal(result.outputs.length, 1);
  assert.equal(assetUploads, 3);
  assert.match(submitContentType, /application\/json/i);
  assert.ok(idempotencyKey.length > 0);
  assert.equal(submitBody?.model_id, 'seedance-2.5-official-1080p');
  assert.deepEqual(submitBody?.asset_ids, ['asset_1', 'asset_2', 'asset_3']);
  assert.equal(submitBody?.duration, 5);
  assert.equal(submitBody?.resolution, '1080p');
  assert.equal(submitBody?.aspect_ratio, '21:9');
});
