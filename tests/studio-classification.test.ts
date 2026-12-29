import assert from "node:assert/strict";
import test from "node:test";
import { customize, initialCustom } from "../shared/master-custom.ts";
import { bindings, catalog, kinds, restoreLibrary, type Item, type Kind } from "../shared/studio-library.ts";
import { productionNode } from "../shared/studio-production.ts";
import type { AssetRef, CanvasDocument, CanvasNode, ModelDescriptor } from "../shared/types.ts";

function picture(label: string, id = "node", asset: Partial<AssetRef> = {}): CanvasNode {
  return {
    type: "image", id, position: { x: 0, y: 0 },
    data: {
      nodeType: "image", label, status: "completed",
      outputAssets: [{
        id: "shared", name: "upload.png", relativePath: "assets/images/upload.png",
        category: "image", kind: "image", createdAt: "", ...asset,
      }],
    },
  };
}

function documentOf(...nodes: CanvasNode[]): CanvasDocument {
  return { id: "doc", projectId: "test", name: "母版", nodes, edges: [], createdAt: "", updatedAt: "" };
}

test("57 个图片节点的通用 image 导入，保留重复引用、图号、分镜后缀和原始连线", () => {
  const rows = [
    "S01 S02 SH03 C03", "SH04 SH05 C03 C04", "S06 S07 S08 P08",
    "SH09 SH10 SH11 C09 C10 C11", "S12 S13 SH14 C14", "SH15 SH16 C16 S15",
    "SH17 SH18 C17 C18", "S19 SH20 SH20B SH21 C20 C21", "SH22 SH23 SH24 C22 C23 C24",
    "SH25 SH26 SH27 SH28 SH29 SH29B C04 C27 C28 C26", "SH30 SH31 S32 C30 C04",
  ];
  const src = documentOf();
  for (const [j, row] of rows.entries()) {
    for (const [i, code] of row.split(" ").entries()) {
      const id = "v" + j + "_" + code;
      src.nodes.push(picture("图" + (i + 1) + " · " + code + (code.endsWith("B") ? " 毛毡实帧" : " · 示例"), id));
      src.edges.push({ id: "ref-" + id, source: id, target: "v" + j });
    }
  }
  const before = structuredClone(src);
  const items = catalog(src, {});
  assert.deepEqual(kinds.map(k => items.filter(i => i.kind === k).length), [21, 0, 10, 1, 25]);
  assert.equal(items.some(i => i.kindSource === "fallback"), false);
  assert.deepEqual(bindings(src, {}, "v0"), ["v0_S01", "v0_S02", "v0_SH03", "v0_C03"]);
  assert.deepEqual(src, before);
  // A specific author-assigned category can override a generic prefix.
  for (const n of src.nodes.filter(n => n.id.endsWith("_C04"))) n.data.outputAssets![0].category = "item";
  const restored = catalog(src, {});
  assert.deepEqual(kinds.map(k => restored.filter(i => i.kind === k).length), [18, 0, 10, 4, 25]);
});

test("区分人物、服装、道具、空间和镜头，解析文件名、节点编号、拆解首帧和生成预设", () => {
  const cases: [CanvasNode, Kind][] = [
    [picture("图4 · C03 · 白衬衣男子"), "角色"], [picture("图2·sh05·城市窗前"), "分镜图"],
    [picture("图2 · ＳＨ１０ · 奶油色沙发"), "分镜图"], [picture("SH16 · 暗室屏幕旁"), "分镜图"],
    [picture("图2 · S02 · 玻璃幕墙"), "场景"], [picture("P01 · 书房"), "道具"],
    [picture("白衬衣男子"), "角色"], [picture("角色三视图 · 张三"), "角色"],
    [picture("角色定妆 · 张三"), "角色"], [picture("人物描述 · 画师"), "角色"],
    [picture("角色服装 · 西装"), "造型"], [picture("造型 · C03 晚礼服"), "造型"],
    [picture("W01 · 某款"), "造型"], [picture("红色礼服"), "造型"],
    [picture("分镜 1 画面 · C01 拿起奖杯"), "分镜图"], [picture("S01 首帧 · 女孩"), "分镜图"],
    [picture("镜头画面 · 会议室"), "分镜图"], [picture("物品三视图"), "道具"],
    [picture("环境空间 · 室内"), "场景"], [picture("城市屋顶"), "场景"],
    [picture("图片", "v01_C03"), "角色"], [picture("图片", "n", { name: "cut-SH20B-v2.png" }), "分镜图"],
    [picture("图片", "n", { relativePath: "assets/images/scene_P08.png" }), "道具"],
    [picture("图片", "n", { category: "character" }), "角色"],
    [picture("图片", "n", { category: "scene" }), "场景"],
    [picture("图片", "n", { role: "character" }), "角色"],
  ];
  for (const [n, expected] of cases) {
    const [i] = catalog(documentOf(n), {});
    assert.equal(i.kind, expected, n.data.label);
    assert.notEqual(i.kindSource, "fallback", n.data.label);
  }
  for (const [preset, expected] of Object.entries({
    "storyboard-sequence": "分镜图", "scene-concept-sheet": "场景",
    "character-3-view": "角色", "product-concept-sheet": "道具",
  })) {
    const node = picture("图片");
    node.data.imageScenarioId = preset;
    assert.equal(catalog(documentOf(node), {})[0].kind, expected);
  }
  const frame = picture("S01 · 演员", "img");
  const director = picture("导演", "d");
  director.type = director.data.nodeType = "director";
  director.data.scriptShots = [{ imageNodeId: "img" } as NonNullable<CanvasNode["data"]["scriptShots"]>[number]];
  assert.equal(catalog(documentOf(frame, director), {})[0].kind, "分镜图");
});

test("仅纠正旧场景兜底，保留手动选择、按入口新增的场景和其他编辑，重复读取及另存稳定", () => {
  const src = documentOf(
    picture("图4 · C03 · 白衬衣男子", "c"), picture("SH05 · 城市窗前", "frame"),
    picture("P01 · 物件", "p"), picture("造型 · 礼服", "w"), picture("C01", "manual"),
    picture("SH03", "group"), picture("角色 01 · 原男主", "old-change"),
    picture("C02", "override"), picture("光色参考", "look0"), picture("SH20B", "hidden"),
  );
  const scene = { kind: "场景" as const };
  src.nodes[0].data.studioItem = scene;
  src.nodes[2].data.studioItem = scene;
  src.nodes[4].data.studioItem = { ...scene, kindSource: "manual" };
  src.nodes[5].data.studioItem = { ...scene, group: "大厅" };
  src.nodes[7].data.studioItem = { kind: "角色" };
  src.nodes[8].data.studioItem = scene;
  const old = (id: string, patch: Partial<Item> = {}): Item =>
    ({ ...scene, id, name: src.nodes.find(n => n.id === id)!.data.label, ...patch });
  const draft = { ...initialCustom(src), items: {
    frame: old("frame", { strength: 71, note: "自定义", art: picture("新图").data.outputAssets![0] }),
    w: old("w", { owner: "c" }), "old-change": old("old-change"), override: old("override"),
    hidden: old("hidden", { hidden: true }), newer: { id: "newer", name: "C03", ...scene, kindSource: "entry" as const },
    other: { id: "other", name: "SH09", kind: "道具" as const },
  } };
  const original = structuredClone({ src, draft });
  const next = restoreLibrary(src, draft);
  assert.equal(next.items.frame.kind, "分镜图");
  assert.equal(next.items.frame.note, "自定义");
  assert.equal(next.items.frame.strength, 71);
  assert.deepEqual(next.items.frame.art, draft.items.frame.art);
  assert.deepEqual(restoreLibrary(src, next), next);
  assert.deepEqual({ src, draft }, original);
  const items = catalog(src, next);
  assert.deepEqual(items.map(i => i.kind), ["角色", "分镜图", "道具", "造型", "场景", "场景", "场景", "场景", "场景", "场景", "道具"]);
  assert.equal(items.find(i => i.id === "w")?.owner, "c");
  const manual = { ...items[0], ...scene, kindSource: "manual" as const };
  const saved = customize(src, { ...next, items: { ...next.items, c: manual } }).draft;
  assert.equal(catalog(saved, {})[0].kind, "场景");
  assert.equal(catalog(saved, {})[0].kindSource, "manual");
  const renamed = customize(src, { ...initialCustom(src), roles: { c: "阿青" } }).draft;
  assert.equal(renamed.nodes[0].data.label, "阿青");
  assert.equal(catalog(renamed, {})[0].kind, "角色");
});

test("五类生成均沿用入口，换图、重命名、导出再打开不受参考图分类干扰", () => {
  const model = { providerId: "mock", id: "image", modality: "image" } as ModelDescriptor;
  const asset = picture("图片", "n", { category: "character" }).data.outputAssets![0];
  for (const kind of kinds) {
    const generated = productionNode({
      action: "style", studioKind: kind, ids: ["target"], label: "同风格生成 · C03", prompt: "生成", inputs: [asset],
    }, model, "result", 0);
    generated.data.outputAssets = [asset];
    const src = documentOf(generated);
    const [i] = catalog(src, {});
    assert.equal(i.kind, kind);
    const edit = { ...i, name: "SH03", art: { ...asset, id: "another" } };
    const saved = customize(src, { ...initialCustom(src), items: { result: edit } }).draft;
    assert.equal(catalog(saved, {})[0].kind, kind);
  }
});

test("无语义图片可见且标明待确认，不将随机文件名或通用 first_frame 误判为场景或角色", () => {
  const n = picture("DSC0123.png", "look0", { role: "first_frame" });
  n.data.prompt = "保持人物、服装、场景和道具一致";
  const [item] = catalog(documentOf(n), {});
  assert.equal(item.kind, "分镜图");
  assert.equal(item.kindSource, "fallback");
});
