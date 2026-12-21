import test from 'node:test';
import assert from 'node:assert/strict';
import {executeMedia,validateMedia} from '../server/studio-libtv.mjs';
import {fileURLToPath} from 'node:url';
const file=fileURLToPath(import.meta.url);
for(const type of ['image','video'])test('模拟 LibTV '+type+' 上传、引用、回读和取回',async t=>{
 const video=type==='video';
 const node={type,id:'node-test-1234',data:{providerId:'libtv',model:video?'magi-2':'doubao-seedream-5-5',durationSec:15,resolution:'1080p',inputAssets:[{kind:'image'}],prompt:'@图片1',label:'示例'}};
 validateMedia(node);
 if(video)assert.throws(()=>validateMedia({...node,data:{...node.data,durationSec:31}}));
 const calls=[];
 const media='https://mock.liblib.tv/file';
 t.mock.method(globalThis,'fetch',async (u,init)=>{assert.equal(u.href,media);if(init.method==='PUT'){assert.equal(init.headers,undefined);return new Response('ok')}return new Response(video?Buffer.from('0000ftyp'):Buffer.from([137,80,78,71]))});
 const c={call:async (tool,p)=>{calls.push(tool);
 if(tool==='upload_ticket')return {originAllowed:true,parts:[{url:media}],path:'p',uploadId:'id'};
 if(tool==='upload_complete')return {file_ref:'file'};
 if(tool==='upload_media')return {status:'completed',nodeId:'image1'};
 if(tool==='create_node'||tool==='generate_video'){
 assert.equal(p.prompt,'{{Node image1}}');assert.equal(p.model,node.data.model);
 assert.deepEqual(p.left??p.referenceImageNodes,['image1']);
 if(video){assert.equal(p.intent,'reference');assert.equal(p.params.resolution,'1080p')}
 return {operationResult:{subjectNodeId:'result'},task_id:'task',status:'queued'}}
 if(tool==='task_status')return {outcome:'SUCCEEDED',result:'done'};
 if(tool==='read_node')return {node:{id:'result',data:{url:[media]}}};
 throw Error(tool)}};
 const out=await executeMedia(c,{saveAssetBuffer:async (_,o)=>o},'a','remote',node,[file],new Map(),async()=>{});
 assert.equal(out.kind,type);assert.equal(calls.at(-1),'read_node')
});

import { Hono } from "hono";
import { registerStudio } from "../server/studio-libtv.mjs";

const reference = { kind: "image", relativePath: "assets/characters/person.png" };
function fixture(t, behavior = {}) {
  const app = new Hono();
  let doc = { id: "batch", revision: "0", nodes: ["role", "form", "shot"].map((id, j) => ({
    id, type: j === 2 ? "video" : "image", data: {
      providerId: "libtv", studioChannel: "libtv", status: "idle",
      model: j === 2 ? "magi-2" : "doubao-seedream-5-5",
      inputAssets: [reference], label: id, resolution: "1080p", durationSec: 8,
      prompt: ["【身份 · 图1】", "图片1：人物", "@图1 出场"][j],
    },
  })) };
  const store = {
    getCanvas: async () => structuredClone(doc),
    resolveAssetAbsolutePath: async (_, path) => { assert.equal(path, reference.relativePath); return file; },
    saveAssetBuffer: async (_, o) => ({ id: o.filename, kind: o.kind }),
    mutateCanvas: async (_, __, update) => {
      const { patch, meta } = update(doc);
      doc = { ...doc, ...patch, revision: String(+doc.revision + 1) };
      return { canvas: doc, meta };
    },
  };
  const url = "https://qa.liblib.tv/a.png";
  const calls = [];
  const controller = new AbortController();
  const client = {
    close() {},
    async call(name, params) {
      calls.push(name);
      if (name === "doctor") return {
        status: "ready", executionAdmission: { canvasRun: !behavior.paused },
        identity: { userId: behavior.user || "A", nickname: "测试" },
      };
      if (name === "search_models") return { matches: doc.nodes.map(n => ({ modelId: n.data.model })) };
      if (name === "get_model") return { inputContract: { model: params.model, parameterSchemas: { reference: {}, generate: {} } } };
      if (name === "create_project") return { projectId: "remote" };
      if (name === "target_project") return {};
      if (name === "upload_ticket") return { originAllowed: true, parts: [{ url }], path: "x", uploadId: "1" };
      if (name === "upload_complete") return { file_ref: "file" };
      if (name === "upload_media") {
        if (behavior.edit) doc.revision = "changed";
        if (behavior.switch) behavior.user = "B";
        if (behavior.stopUpload) controller.abort();
        return { nodeId: "ref", status: behavior.upload ?? "completed" };
      }
      if (name === "generate_video" || name === "create_node") {
        assert.ok(params.prompt.includes("{{Node ref}}"));
        assert.equal(params.params.count, 1);
        assert.equal(params.idempotencyKey, "studio-" + params.name);
        if (behavior.cancel) controller.abort();
        return { task_id: "cop_operation", generation: { task_id: "task-" + params.name }, nodeId: params.name, status: "queued" };
      }
      if (name === "task_status") {
        if (behavior.offline) throw Error("断开");
        assert.equal(params.project_id, "remote");
        assert.match(params.task_id, /^task-/);
        return { outcome: behavior.outcome || "SUCCEEDED" };
      }
      if (name === "read_node") return { node: { id: params.node, data: { url: params.node === "shot" ? url + ".mp4" : url } } };
      throw Error(name);
    },
  };
  t.mock.method(globalThis, "fetch", async (u, init) => {
    if (init.method === "PUT") return new Response("ok");
    return new Response(u.href.endsWith(".mp4") ? Buffer.from("0000ftyp") : Buffer.from([137,80,78,71]));
  });
  registerStudio(app, store, {
    async run(c, opts, work) {
      try {
        await work({ signal: controller.signal, progress() {} });
        return c.json({ ok: true });
      } catch (e) {
        return c.json({ error: e.message }, 409);
      } finally { await opts.dispose(); }
    },
  }, () => true, async () => client);
  const post = (route, body) => app.request("/projects/local/" + route, { method: "POST", body: JSON.stringify(body) });
  const token = async () => (await (await post("studio-libtv/check", {})).json()).token;
  const run = async auth => post("canvases/batch/studio-libtv", { revision: doc.revision, token: auth ?? await token() });
  const recheck = () => post("canvases/batch/studio-libtv/recheck", { nodeId: "role" });
  return { calls, doc: () => doc, token, run, recheck };
}

test("正式批次串行补角色、造型并生成视频，复用上传，禁止重复派发", async t => {
  const f = fixture(t);
  const token = await f.token();
  assert.equal((await f.run(token)).status, 200);
  assert.deepEqual(f.doc().nodes.map(n => n.data.outputAssets[0].kind), ["image", "image", "video"]);
  assert.equal(f.calls.filter(n => n === "upload_ticket").length, 1);
  assert.equal((await f.run(token)).status, 403);
  assert.equal((await f.run()).status, 409);
  assert.equal(f.calls.filter(n => n === "create_node").length, 2);
});

for (const phase of ["edit", "switch", "stopUpload"]) {
  test("参考图上传期间改稿、切账号或暂停都不会派发付费任务 · " + phase, async t => {
    const f = fixture(t, { [phase]: true });
    assert.equal((await f.run()).status, 409);
    assert.ok(f.calls.includes("upload_media"));
    assert.ok(!f.calls.includes("create_node"));
    assert.ok(!f.doc().nodes[0].data.studioSubmitted);
    if (phase === "stopUpload") assert.equal(f.doc().nodes[0].data.status, "idle");
  });
}

test("派发后按下暂停，取回已付费镜头且不派发下一项", async t => {
  const f = fixture(t, { cancel: true });
  await f.run();
  assert.deepEqual(f.doc().nodes.map(n => n.data.status), ["completed", "idle", "idle"]);
  assert.equal(f.calls.filter(n => n === "create_node").length, 1);
});

test("原任务中断后，即使暂停新生成也能按原编号回读；换账号不允许取回", async t => {
  const behavior = { offline: true };
  const f = fixture(t, behavior);
  await f.run();
  assert.equal(f.doc().nodes[0].data.studioUncertain, true);
  assert.equal(f.doc().nodes[0].data.studioTask, "task-role");
  Object.assign(behavior, { offline: false, paused: true, user: "B" });
  assert.equal((await f.recheck()).status, 403);
  Object.assign(behavior, { user: "A", outcome: "running" });
  assert.equal((await f.recheck()).status, 409);
  behavior.outcome = "SUCCEEDED";
  assert.equal((await f.recheck()).status, 200);
  assert.equal(f.doc().nodes[0].data.status, "completed");
  assert.equal(f.doc().nodes[0].data.studioUncertain, false);
  assert.equal(f.calls.filter(n => n === "create_node").length, 1);
});

test("测试节点、审核拒绝、账号切换均不能发起 LibTV 生成", async t => {
  const behavior = { upload: "review_rejected" };
  const f = fixture(t, behavior);
  const d = f.doc().nodes[0].data;
  d.studioChannel = "test";
  assert.equal((await f.run()).status, 400);
  d.studioChannel = "libtv";
  const token = await f.token();
  behavior.user = "B";
  assert.equal((await f.run(token)).status, 409);
  assert.ok(!f.calls.includes("create_project"));
  await f.run();
  assert.ok(!f.calls.includes("create_node"));
  assert.equal(f.doc().nodes[0].data.studioUncertain, false);
});

test("视频形态切换与手工图号引用均精确映射为 LibTV 节点顺序", async t => {
  const media = "https://mock.liblib.tv/morph.mp4";
  let uploaded = 0;
  let capturedPrompt = "";
  let capturedRefs = [];
  t.mock.method(globalThis, "fetch", async (_u, init) => {
    if (init?.method === "PUT") return new Response("ok");
    return new Response(Buffer.from("0000ftyp"));
  });
  const c = {
    async call(tool, p) {
      if (tool === "upload_ticket") return { originAllowed: true, parts: [{ url: media }], path: "p", uploadId: "id" };
      if (tool === "upload_complete") return { file_ref: "file" };
      if (tool === "upload_media") return { status: "completed", nodeId: "ref-" + (++uploaded) };
      if (tool === "generate_video") {
        capturedPrompt = p.prompt;
        capturedRefs = p.referenceImageNodes;
        return { operationResult: { subjectNodeId: "res" }, task_id: "task-1", status: "queued" };
      }
      if (tool === "task_status") return { outcome: "SUCCEEDED" };
      if (tool === "read_node") return { node: { id: "res", data: { url: [media] } } };
      throw Error(tool);
    },
  };
  const node = {
    type: "video",
    id: "morph-shot",
    data: {
      providerId: "libtv",
      model: "magi-2",
      durationSec: 12,
      resolution: "1080p",
      inputAssets: [{ kind: "image" }, { kind: "image" }],
      prompt: "@图片1 出场。\n【出镜形态】张三起始为@图片1（工装），在第3–5秒切换至图2（礼服）。【形态结束】",
      label: "换装镜",
    },
  };
  await executeMedia(c, { saveAssetBuffer: async (_, o) => o }, "p", "remote", node, [file, file + "#2"], new Map([
    [file, "node-work"],
    [file + "#2", "node-formal"],
  ]), async () => {});
  assert.deepEqual(capturedRefs, ["node-work", "node-formal"]);
  assert.equal(
    capturedPrompt,
    "{{Node node-work}} 出场。\n【出镜形态】张三起始为{{Node node-work}}（工装），在第3–5秒切换至{{Node node-formal}}（礼服）。【形态结束】",
  );
});
