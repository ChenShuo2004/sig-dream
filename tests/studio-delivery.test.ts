import test from "node:test";
import assert from "node:assert/strict";
import { initialCustom } from "../shared/master-custom.ts";
import { studioChoices, guardStudioRoute, libModels } from "../shared/studio-channel.ts";
import { customerProgress, mergeCustomers, type FinalCut } from "../shared/studio-delivery.ts";
import { productionNode, recoverStyleVersions, signature, type Version } from "../shared/studio-production.ts";
import { lockedVersion } from "../shared/studio-queue.ts";
import type { AssetRef, CanvasDocument, ModelDescriptor } from "../shared/types.ts";

const art = { kind: "image", id: "portrait", relativePath: "assets/characters/a.png", name: "甲", createdAt: "" } as AssetRef;
const take: AssetRef = { ...art, kind: "video", id: "take", relativePath: "assets/videos/a.mp4" };
const spec = { action: "video" as const, label: "镜头", ids: ["shot"], prompt: "@图1 挥手",
  duration: 6, resolution: "1080p", ratio: "16:9" as const, inputs: [art] };

test("正式通道仅暴露内建 LibTV 契约，测试与文本模型独立，通用执行器拒绝正式任务", () => {
  const models = libModels.map(m => ({ ...m, providerId: "native" }));
  const text = { providerId: "native", modality: "text" } as ModelDescriptor;
  for (const kind of ["image", "video"] as const) {
    const all = [...models, ...libModels, text];
    assert.deepEqual(studioChoices(all, kind, "libtv").map(m => m.providerId), ["libtv"]);
    assert.deepEqual(studioChoices(all, kind, "test").map(m => m.providerId), ["native"]);
  }
  assert.deepEqual(studioChoices([text], "text", "libtv"), [text]);
  assert.deepEqual(studioChoices(libModels, "image", "test"), []);
  const prod = productionNode({ ...spec, resolution: "720p", ratio: "auto" }, libModels[1], "n", 0);
  assert.equal(prod.data.resolution, "1080p");
  assert.equal(prod.data.aspectRatio, "16:9");
  assert.throws(() => guardStudioRoute(prod), /LibTV/);
  assert.throws(() => productionNode({ ...spec, ratio: "3:2" }, libModels[1], "n", 0), /画幅/);
  assert.throws(() => productionNode({ ...spec, duration: 3 }, libModels[1], "n", 0), /时长/);
  const native = productionNode(spec, models[1], "n", 0);
  assert.equal(native.data.studioChannel, "test");
  assert.doesNotThrow(() => guardStudioRoute(native));
});

test("导入按行、制表符和分隔符客户需求，同名取最后一行，已建客户不被覆盖", () => {
  assert.deepEqual(mergeCustomers([{ name: "保留", id: "saved", intro: "原稿" }],
    "保留｜新稿\r\n\t无公司\n甲｜原版\n乙\t两列\t合并\n甲|改版\n\n丙"), [
    { name: "保留", id: "saved", intro: "原稿" }, { name: "甲", intro: "改版" },
    { name: "乙", intro: "两列 合并" }, { name: "丙", intro: "" },
  ]);
});

function example() {
  const src = { id: "customer", nodes: [
    { id: "portrait", type: "image", data: { label: "角色 01", nodeType: "image", status: "completed", outputAssets: [art] } },
    { id: "shot", type: "video", data: { label: "第2镜", nodeType: "video", status: "idle", durationSec: 6,
      prompt: spec.prompt, resolution: "720p" } },
    { id: "old", type: "video", data: { label: "第1镜", nodeType: "video", status: "completed", prompt: "片头",
      outputAssets: [{ ...take, id: "opening", relativePath: "assets/videos/opening.mp4" }] } },
  ], edges: [{ id: "edge", source: "portrait", target: "shot" }] } as CanvasDocument;
  const draft = initialCustom(src);
  draft.company = "甲公司";
  const version: Version = { action: "video", ids: ["shot"], label: spec.label, channel: "libtv",
    canvas: "batch", node: "generated", state: "待审核", estimate: 0, model: "MAGI-2", asset: take,
    time: 1, signature: signature(spec) };
  const history = [version];
  const read = (final?: FinalCut) => customerProgress({ project: "p", src, draft, docs: [], jobs: [], history, final });
  return { src, draft, version, read, history };
}

test("本机记录丢失后回收已发出的 LibTV 任务，旧的测试记录按画布归类，不复活未提交项", () => {
  const { src, version, draft } = example();
  const task = productionNode(spec, libModels[1], version.node, 0);
  Object.assign(task.data, { studioSource: src.id, studioVideoTarget: "shot", studioSignature: version.signature,
    status: "error", studioSubmitted: true, studioUncertain: true });
  const other = { ...task, id: "old", data: { ...task.data, providerId: "local", studioChannel: undefined,
    status: "completed" as const, outputAssets: [take] } };
  const idle = { ...task, id: "idle", data: { ...task.data, status: "idle" as const, studioSubmitted: false } };
  const docs = [{ ...src, id: version.canvas, nodes: [task, other, idle] }];
  const history = [{ ...version, node: "old", channel: undefined, state: "已采用" }];
  const rows = recoverStyleVersions(src.id, docs, history);
  assert.equal(rows.length, 2);
  const lost = rows.find(v => v.node === version.node)!;
  assert.equal(lost.channel, "libtv");
  assert.equal(lost.state, "待核对");
  assert.ok(lockedVersion(lost));
  assert.equal(rows.find(v => v.node === "old")?.channel, "test");
  assert.equal(recoverStyleVersions(src.id, docs, rows), rows);
  draft.videos = { shot: { asset: take, signature: signature(spec) } };
  const p = customerProgress({ project: "p", src, draft, history, docs, jobs: [] });
  assert.equal(p.approved, 0);
  assert.equal(p.submitted, 1);
  assert.equal(p.status, "待核对");
  assert.equal(p.ready, false);
});

test("完成未验收、已验收、过期、退回、测试结果分别计算，不把不可用视频写入成片", () => {
  const { draft, read, version } = example();
  assert.equal(read().generated, 1);
  assert.equal(read().waiting, 1);
  assert.equal(read().ready, false);
  draft.videos = { shot: { asset: take, signature: signature(spec) } };
  version.state = "已采用";
  const done = read();
  assert.deepEqual(done.clips.map(a => a.id), ["opening", "take"]);
  assert.equal(done.approved, 1);
  assert.equal(done.reused, 1);
  assert.equal(done.ready, true);
  const final = { inputs: done.inputs, asset: take };
  assert.ok(read(final).output);
  draft.scripts.shot = "@图1 走远";
  assert.equal(read(final).output, undefined);
  assert.equal(read().approved, 0);
  assert.equal(read().generated, 0);
  delete draft.scripts.shot;
  version.channel = "test";
  assert.equal(read().submitted, 0);
  assert.equal(read().ready, false);
  delete draft.videos.shot;
  version.channel = "libtv";
  version.state = "已退回";
  assert.equal(read().status, "已退回");
  assert.equal(read().ready, false);
});

test("补图进度识别待定妆照片与无主造型，输入文件变化后重新体检", () => {
  const { draft, src, history } = example();
  const read = (files = "") => customerProgress({ project: "p", src, draft, docs: [], jobs: [], history,
    check: { files, invalid: 1 } });
  draft.photos.portrait = { ...art, id: "photo" };
  draft.items = { dress: { id: "dress", name: "礼服", art, kind: "造型" } };
  assert.equal(read().complete, 0);
  draft.items.dress.owner = "portrait";
  draft.images.portrait = { ...art, id: "alternate" };
  const p = read();
  assert.equal(p.complete, 2);
  assert.match(read(p.files).errors.join(), /文件异常/);
  draft.images.portrait = { ...art, id: "another" };
  assert.equal(read(p.files).checked, false);
});
