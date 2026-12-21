import assert from "node:assert/strict";
import test from "node:test";
import { customize, initialCustom, type Custom } from "../shared/master-custom.ts";
import { catalog } from "../shared/studio-library.ts";
import { formPlan } from "../shared/studio-forms.ts";
import { inspectShot, referenceProblems } from "../shared/studio-preflight.ts";
import { checkpoints, lockedVersion, reconcileVersion, reviewVersion, videoState } from "../shared/studio-queue.ts";
import { recoverStyleVersions, type Version } from "../shared/studio-production.ts";
import { shotScript } from "../shared/studio-shot.ts";
import type { AssetRef, CanvasDocument, CanvasNode, WorkflowJob } from "../shared/types.ts";
import { draftStorageKey, restoreDraft, writeStudioJson } from "../web/src/components/chrome/custom-studio/studioStorage.ts";

function asset(id: string, kind: "image" | "video" = "image"): AssetRef {
  return { id, kind, name: id, relativePath: id + (kind === "image" ? ".png" : ".mp4"), createdAt: "2026-12-01T00:00:00Z" };
}

function master(): CanvasDocument {
  const nodes: CanvasNode[] = ["角色 01 · 林总", "旧会场", "道具奖杯"].map((label, i) => ({
    id: "ref" + i, position: { x: 0, y: i * 100 }, type: "image",
    data: { nodeType: "image", label, status: "completed", outputAssets: [asset(label)] },
  }));
  for (const id of ["one", "two"]) {
    nodes.push({
      id, position: { x: 600, y: 0 }, type: "video",
      data: {
        nodeType: "video", label: id, durationSec: 8, status: "completed",
        prompt: id === "one" ? "@图片1 林总走向旧会场，接过道具奖杯。林总：出发！" : "原片空镜",
        outputAssets: [asset(id, "video")],
      },
    });
  }
  nodes.push({
    id: "table", type: "text", position: { x: 400, y: 0 },
    data: {
      nodeType: "text", label: "故事板", status: "completed",
      scriptShots: ["one", "two"].map((id, i) => ({
        id: "s" + i, videoNodeId: id, index: i + 1, title: id, scene: i ? "海滩" : "旧会场",
        visualPrompt: i ? "原片空镜" : "林总走向旧会场",
        lines: i ? [] : [{ speakerName: "林总", text: "出发！", startSec: 2, endSec: 5 }],
        durationSec: 8, camera: "中景", lighting: "自然光",
      })),
    },
  });
  return {
    id: "source", name: "母版", updatedAt: "", createdAt: "", nodes,
    viewport: { x: 0, y: 0, zoom: 1 },
    edges: ["ref0", "ref1", "ref2", "table", "table"].map((source, j) => ({
      id: "edge" + j, source, target: j === 4 ? "two" : "one",
    })),
  } as CanvasDocument;
}

function inspect(src: CanvasDocument, d: Custom) {
  const plan = customize(src, d);
  const shot = src.nodes.find(n => n.id === "one")!;
  return inspectShot({
    src, draft: plan.draft, custom: d, shot, items: catalog(src, d),
    errors: plan.editErrors.one ? [plan.editErrors.one] : [],
  });
}

test("改写角色、场景、道具、剧情、对白仅使关联分镜失效，保留另一镜原片及图结构", () => {
  const src = master();
  const original = structuredClone(src);
  const d = initialCustom(src);
  const [, scene, prop] = catalog(src, d);
  d.roles.ref0 = "陈总";
  d.items = {
    ref1: { ...scene, name: "新会场", art: asset("新会场") },
    ref2: { ...prop, name: "奖牌", art: asset("奖牌") },
  };
  d.shotEdits = { one: { plot: "林总跑进旧会场", dialogue: "林总：加油！" } };
  const { draft, affected } = customize(src, d);
  assert.equal(draft.nodes[3].data.prompt, "@图片1 陈总跑进新会场，接过奖牌。陈总：加油！");
  assert.deepEqual(shotScript(draft, "one")?.lines, [
    { speakerName: "陈总", text: "加油！", startSec: 2, endSec: 5 },
  ]);
  assert.equal(shotScript(draft, "one")?.visualPrompt, "陈总跑进新会场");
  assert.equal(shotScript(draft, "one")?.scene, "新会场");
  assert.equal(shotScript(draft, "one")?.camera, "中景");
  assert.ok(affected.has("one") && !affected.has("two"));
  assert.deepEqual(draft.nodes[4], src.nodes[4]);
  assert.deepEqual(shotScript(draft, "two"), shotScript(src, "two"));
  assert.deepEqual(draft.edges, src.edges);
  assert.deepEqual(src, original);
  assert.deepEqual(inspect(src, d).errors, []);
});

test("清空提示词、缩短时长、缺图和失效连线即时反馈，清空台词不会复活原对白", () => {
  const src = master();
  const d = initialCustom(src);
  d.scripts.one = "";
  assert.match(inspect(src, d).errors.join(), /提示词/);
  delete d.scripts.one;
  d.shotEdits = { one: { dialogue: "" } };
  const { draft } = customize(src, d);
  assert.doesNotMatch(draft.nodes[3].data.prompt!, /出发/);
  assert.deepEqual(shotScript(draft, "one")?.lines, []);
  d.shotEdits.one = { dialogue: "甲：" + "长对白".repeat(40), duration: 4 };
  assert.match(inspect(src, d).errors.join(), /说不完/);
  delete src.nodes[0].data.outputAssets;
  assert.match(inspect(src, d).errors.join(), /缺图/);
  d.refs = { one: ["不存在"] };
  assert.match(inspect(src, d).errors.join(), /失效引用/);
});

test("体检合并连线和随镜附图，图序、上限、空缺与越界编号一致", () => {
  const src = master(), d = initialCustom(src);
  src.nodes[3].data.inputAssets = Array.from({ length: 8 }, (_, i) => asset("inline" + i));
  d.scripts.one = "@图1 @图片 10 @图11 @图0";
  const bad = inspect(src, d);
  assert.equal(bad.after.refs.length, 11);
  assert.match(bad.errors.join(), /最多 10/);
  assert.match(bad.errors.join(), /@图0/);
  d.shotEdits = { one: { inline: { 0: null, 2: asset("替换") } } };
  const next = inspect(src, d);
  assert.equal(next.after.refs.length, 10);
  assert.equal(next.after.refs[4].asset?.id, "替换");
  assert.deepEqual(next.errors.length, 2);
  assert.match(next.errors.join(), /@图11/);
  assert.equal(src.nodes[3].data.inputAssets?.length, 8);
  assert.deepEqual(referenceProblems("＠图1 @图片 10 @image2", 10), []);
  assert.equal(referenceProblems("@图片 @图-1 @图1.5", 3).length, 3);
});

test("只提示指定要替换的原品牌、原人名，避免误报新名称中包含的旧名", () => {
  const src = master(), d = initialCustom(src);
  assert.deepEqual(inspect(src, d).warnings, []);
  d.mode = "严格";
  d.company = "新月";
  d.original = "明日科技有限公司";
  d.scripts.one = "明日科技与林总出席";
  d.roles.ref0 = "新林总";
  const warnings = inspect(src, d).warnings.join();
  assert.match(warnings, /原品牌「明日科技」/);
  assert.match(warnings, /原人名「林总」/);
  d.mode = "智能";
  assert.doesNotMatch(inspect(src, d).warnings.join(), /原人名/);
});

test("变身规则使用编辑后的时长，越界不可通过", () => {
  const src = master(), d = initialCustom(src);
  d.items = { suit: { kind: "造型", id: "suit", name: "礼服", owner: "ref0", art: asset("suit") } };
  d.refs = { one: ["ref0", "suit"] };
  d.forms = { one: { ref0: { from: "ref0", to: "suit", start: 2, end: 6, method: "换装" } } };
  d.shotEdits = { one: { duration: 5 } };
  const n = customize(src, d).draft.nodes[3];
  assert.match(formPlan(n, d, catalog(src, d), d.refs.one).errors.join(), /0–5/);
});

function version(id: string, state: string): Version {
  return { node: id, ids: [id], canvas: "batch", action: "video", time: 1000, label: id, model: "magi-2", estimate: 0, state, signature: id };
}
test("暂停保留成功项，正在收尾的单镜继续回读，断点不能重发已提交或待确认项", () => {
  const doc = master();
  doc.id = "batch";
  const job = { id: "j", kind: "workflow", canvasId: "batch", status: "cancelled" } as WorkflowJob;
  const v = version("one", "生成中");
  const pending = version("two", "排队中");
  const n = doc.nodes[4];
  delete n.data.outputAssets;
  n.data.status = "idle";
  const done = reconcileVersion(v, doc, [job]);
  const paused = reconcileVersion(pending, doc, [job]);
  assert.equal(done.state, "待审核");
  assert.equal(paused.state, "已暂停");
  assert.deepEqual(checkpoints([done, paused]), [paused]);
  n.data.studioSubmitted = true;
  const finishing = reconcileVersion(pending, doc, [job]);
  assert.equal(finishing.state, "正在收尾");
  assert.ok(lockedVersion(finishing));
  n.data.studioUncertain = true;
  const uncertain = reconcileVersion(finishing, doc, [job]);
  assert.equal(uncertain.state, "待核对");
  assert.deepEqual(checkpoints([uncertain, paused]), []);
  assert.equal(videoState([uncertain], "two", "新稿"), "待核对");
  n.data.status = "completed";
  n.data.outputAssets = [asset("take", "video")];
  assert.equal(reconcileVersion(uncertain, doc, []).state, "待审核");
});

test("验收和退回仅影响对应镜头，失败重试被新版本取代，旧签名不代表当前输入", () => {
  const first = { ...version("one", "待审核"), asset: asset("first", "video") };
  const second = { ...version("two", "已采用"), asset: asset("second", "video") };
  const failed = { ...first, node: "old", state: "失败" };
  const pass = reviewVersion([first, second, failed], first, true);
  assert.deepEqual(checkpoints(pass), []);
  assert.equal(videoState(pass, "one", "one"), "已采用");
  assert.equal(videoState(pass, "one", "新稿"), undefined);
  const rejected = reviewVersion(pass, first, false);
  assert.equal(rejected[0].state, "已退回");
  assert.deepEqual(rejected[1], second);
  assert.deepEqual(checkpoints(rejected), [rejected[0]]);
});

test("草稿按项目与画布隔离，兼容旧草稿；从任务画布恢复成片不覆盖验收记录", t => {
  const data = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const doc = master(), key = draftStorageKey("p", "c");
  assert.ok(writeStudioJson(key, { scripts: { one: "台词" }, videos: { one: { asset: asset("take", "video"), signature: "s" } } }));
  assert.equal(restoreDraft(key, doc).scripts.one, "台词");
  assert.equal(restoreDraft(key, doc).videos?.one.asset.id, "take");
  assert.equal(restoreDraft(draftStorageKey("p", "d"), doc).scripts.one, undefined);
  assert.equal(restoreDraft(draftStorageKey("q", "c"), doc).scripts.one, undefined);
  data.set(key, "{");
  assert.deepEqual(restoreDraft(key, doc), initialCustom(doc));
  Object.assign(doc.nodes[3].data, { studioSource: "master", studioVideoTarget: "one", studioSignature: "one" });
  assert.deepEqual(recoverStyleVersions("other", [doc], []), []);
  const history = recoverStyleVersions("master", [doc], []);
  assert.equal(history[0].action, "video");
  assert.equal(history[0].signature, "one");
  history[0].state = "已退回";
  assert.equal(recoverStyleVersions("master", [doc], history)[0].state, "已退回");
});
