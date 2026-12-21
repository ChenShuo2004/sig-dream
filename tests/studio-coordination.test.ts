import test from "node:test";
import assert from "node:assert/strict";
import { customize, initialCustom } from "../shared/master-custom.ts";
import { catalog } from "../shared/studio-library.ts";
import {
  impactSummary,
  planSceneReplace,
  replaceScene,
  roleTraitResidues,
  splitDualLookItems,
} from "../shared/studio-coordination.ts";
import { inspectShot } from "../shared/studio-preflight.ts";
import type { AssetRef, CanvasDocument, CanvasNode } from "../shared/types.ts";

const imgAsset = (id: string): AssetRef => ({
  id,
  kind: "image",
  name: id + ".png",
  relativePath: "assets/images/" + id + ".png",
  createdAt: "",
});

const vidAsset = (id: string): AssetRef => ({
  id,
  kind: "video",
  name: id + ".mp4",
  relativePath: "assets/videos/" + id + ".mp4",
  createdAt: "",
});

function makeDoc(): CanvasDocument {
  return {
    id: "doc-1",
    name: "母版",
    nodes: [
      {
        id: "scene-office",
        type: "image",
        position: { x: 0, y: 0 },
        data: {
          label: "01-01 · 羊年办公室全景",
          nodeType: "image",
          status: "completed",
          studioItem: { kind: "场景" },
          outputAssets: [imgAsset("office")],
        },
      },
      {
        id: "scene-hall",
        type: "image",
        position: { x: 0, y: 200 },
        data: {
          label: "04-01 · 新客户科技展厅",
          nodeType: "image",
          status: "completed",
          studioItem: { kind: "场景" },
          outputAssets: [imgAsset("hall")],
        },
      },
      {
        id: "role-tech",
        type: "image",
        position: { x: 0, y: 400 },
        data: {
          label: "角色 02 · 技术人员",
          nodeType: "image",
          status: "completed",
          studioItem: { kind: "角色" },
          outputAssets: [imgAsset("tech")],
        },
      },
      {
        id: "board-group",
        type: "image",
        position: { x: 0, y: 600 },
        data: {
          label: "01-05 · 六人办公室金光出现",
          nodeType: "image",
          status: "completed",
          studioItem: { kind: "分镜图" },
          outputAssets: [imgAsset("group")],
        },
      },
      {
        id: "shot-1",
        type: "video",
        position: { x: 400, y: 0 },
        data: {
          label: "第一幕",
          nodeType: "video",
          status: "completed",
          durationSec: 15,
          prompt: "以@图片1羊年办公室全景开场，@图片2技术人员在工位，他皱眉看屏幕，@图片3六人抬头。",
          outputAssets: [vidAsset("v1")],
        },
      },
      {
        id: "shot-2",
        type: "video",
        position: { x: 400, y: 300 },
        data: {
          label: "第二幕",
          nodeType: "video",
          status: "completed",
          durationSec: 15,
          prompt: "以@图片1新客户科技展厅开场。",
          outputAssets: [vidAsset("v2")],
        },
      },
    ],
    edges: [
      { id: "e1", source: "scene-office", target: "shot-1" },
      { id: "e2", source: "role-tech", target: "shot-1" },
      { id: "e3", source: "board-group", target: "shot-1" },
      { id: "e4", source: "scene-hall", target: "shot-2" },
    ],
  } as unknown as CanvasDocument;
}

test("场景跨镜全局替换保留参考图顺序并同步替换场景词，拒绝同镜重复场景", () => {
  const src = makeDoc();
  const d = initialCustom(src);
  const preview = planSceneReplace(src, d, "scene-office", "scene-hall");
  assert.equal(preview.errors.length, 0);
  assert.deepEqual(preview.changed.map(s => s.n.id), ["shot-1"]);

  const res = replaceScene(src, d, "scene-office", "scene-hall");
  assert.equal(res.count, 1);
  assert.deepEqual(res.patch.refs["shot-1"], ["scene-hall", "role-tech", "board-group"]);

  const nextCustom = { ...d, ...res.patch };
  const plan = customize(src, nextCustom);
  const shot1 = plan.draft.nodes.find(n => n.id === "shot-1")!;
  assert.match(shot1.data.prompt!, /新客户科技展厅/);

  // 同镜已有目标场景时必须拒绝合并槽位
  const dupCustom = { ...d, refs: { "shot-1": ["scene-office", "scene-hall"] } };
  assert.throws(() => replaceScene(src, dupCustom, "scene-office", "scene-hall"), /已有目标场景/);
});

test("变更影响总览精确区分待重跑与可复用镜头，并标出受牵连原分镜图", () => {
  const src = makeDoc();
  const base = initialCustom(src);
  const res = replaceScene(src, base, "scene-office", "scene-hall");
  const d = { ...base, ...res.patch };
  const items = catalog(src, d);
  const plan = customize(src, d);
  const shots = src.nodes.filter(n => n.type === "video") as CanvasNode[];

  const summary = impactSummary({
    src,
    d,
    items,
    shots,
    affectedSet: plan.affected,
    isApproved: () => false,
  });
  assert.deepEqual(summary.needRender.map(s => s.id), ["shot-1"]);
  assert.deepEqual(summary.reusable.map(s => s.id), ["shot-2"]);
  assert.ok(summary.staleStoryboards.some(i => i.id === "board-group"));

  // inspectShot 也应给出未重绘分镜图与性别残留词告警
  const femaleCustom = {
    ...d,
    roles: { "role-tech": "女架构师" },
  };
  const femalePlan = customize(src, femaleCustom);
  const report = inspectShot({
    src,
    draft: femalePlan.draft,
    custom: femaleCustom,
    shot: shots[0],
    items: catalog(src, femaleCustom),
    errors: [],
  });
  assert.ok(report.warnings.some(w => w.includes("原母版分镜图")));
  assert.ok(report.warnings.some(w => w.includes("已改为女性") && w.includes("他")));
});

test("双造型自动拆单排幂等挂载办公装与礼服子造型，不重复创建", () => {
  const src = makeDoc();
  const d = initialCustom(src);
  const items = catalog(src, d);
  const role = items.find(i => i.id === "role-tech")!;
  const first = splitDualLookItems(role, imgAsset("top1"), imgAsset("bot1"), items, d);
  assert.equal(first.work.name, "办公装（上排）");
  assert.equal(first.formal.name, "礼服（下排）");
  assert.equal(first.work.owner, role.id);

  const nextCustom = { ...d, ...first.patch };
  const nextItems = catalog(src, nextCustom);
  const second = splitDualLookItems(role, imgAsset("top2"), imgAsset("bot2"), nextItems, nextCustom);
  assert.equal(second.work.id, first.work.id);
  assert.equal(second.formal.id, first.formal.id);
  assert.equal(second.work.art?.id, "top2");
  assert.equal(second.formal.art?.id, "bot2");
});

test("跨性别改角特征残留词扫描", () => {
  assert.ok(roleTraitResidues("他摸了摸八字胡", "老板", "女总裁").some(w => w.includes("八字胡")));
  assert.ok(roleTraitResidues("她撩起长卷发", "设计师", "潮酷男设计师").some(w => w.includes("长卷发")));
  assert.deepEqual(roleTraitResidues("大家一起鼓掌", "老板", "女总裁"), []);
});
