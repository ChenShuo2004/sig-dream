import test from "node:test";
import assert from "node:assert/strict";
import { initialCustom } from "../shared/master-custom.ts";
import { bindings, catalog } from "../shared/studio-library.ts";
import type { AssetRef, CanvasDocument, CanvasNode } from "../shared/types.ts";
import {
  buildLibraryRequestSpec,
  buildScriptAdaptRequest,
  buildStudyKey,
  buildVideoRequestSpec,
  parseCustomerRows,
} from "../web/src/components/chrome/custom-studio/studioHelpers.ts";

const makeAsset = (id: string, extra: Partial<AssetRef> = {}): AssetRef => ({
  id,
  name: id,
  relativePath: id + ".png",
  kind: "image",
  createdAt: "",
  ...extra,
});

function makeFixture(): CanvasDocument {
  return {
    id: "master-1",
    name: "年度汇报母版",
    createdAt: "",
    updatedAt: "",
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [
      {
        id: "role-1",
        type: "image",
        position: { x: 0, y: 0 },
        data: {
          label: "角色 01 · 林总",
          nodeType: "image",
          status: "completed",
          outputAssets: [makeAsset("role-orig", { width: 768, height: 1024 })],
        },
      },
      {
        id: "scene-1",
        type: "image",
        position: { x: 0, y: 200 },
        data: {
          label: "主会场舞台",
          nodeType: "image",
          status: "completed",
          outputAssets: [makeAsset("scene-orig", { width: 1920, height: 1080 })],
        },
      },
      {
        id: "shot-1",
        type: "video",
        position: { x: 400, y: 0 },
        data: {
          label: "镜头 01",
          nodeType: "video",
          status: "completed",
          prompt: "林总在主会场宣布年度目标",
          durationSec: 12,
          aspectRatio: "16:9",
          resolution: "1080p",
          outputAssets: [
            {
              id: "vid-1",
              name: "shot1.mp4",
              relativePath: "shot1.mp4",
              kind: "video",
              createdAt: "",
            },
          ],
        },
      },
    ],
    edges: [
      { id: "e1", source: "role-1", target: "shot-1" },
      { id: "e2", source: "scene-1", target: "shot-1" },
    ],
  } as unknown as CanvasDocument;
}

test("parseCustomerRows 按公司名去重并忽略空行", () => {
  const rows = parseCustomerRows(
    "\n星河科技｜年终盛典\n  \n星河科技\t重复行\n远景文化｜新品发布\n",
  );
  assert.deepEqual(rows, ["星河科技\t重复行", "远景文化｜新品发布"]);
});

test("buildStudyKey 按项目、路径与分析类别生成稳定键", () => {
  const a = makeAsset("p1", { relativePath: "roles/a.png" });
  const b = makeAsset("p2", {
    sourceProjectId: "other-proj",
    relativePath: "roles/a.png",
  });
  assert.notEqual(
    buildStudyKey("proj-1", a, "style"),
    buildStudyKey("proj-1", a, "photo"),
  );
  assert.notEqual(
    buildStudyKey("proj-1", a, "style"),
    buildStudyKey("proj-1", b, "style"),
  );
});

test("buildScriptAdaptRequest 保留镜头数与定制模式描述", () => {
  const doc = makeFixture();
  const draft = { ...initialCustom(doc), company: "新锐科技", brief: "突出研发团队" };
  const shots = doc.nodes.filter((n) => n.type === "video");
  const spec = buildScriptAdaptRequest(draft, shots, { draft: doc });
  assert.equal(spec.action, "script");
  assert.deepEqual(spec.ids, ["shot-1"]);
  assert.match(spec.prompt, /联动角色与剧情/);
  assert.match(spec.prompt, /新锐科技/);
  assert.match(spec.prompt, /突出研发团队/);
});

test("buildLibraryRequestSpec 区分专业工作台与引导模式的 cast 选项并正确构建 style 参考顺序", () => {
  const doc = makeFixture();
  const draft = initialCustom(doc);
  draft.photos["role-1"] = makeAsset("new-portrait");
  const items = catalog(doc, draft);
  const shots = doc.nodes.filter((n) => n.type === "video");
  const pictures = doc.nodes.filter((n) => n.type === "image");
  const getItem = (id: string) => items.find((i) => i.id === id);
  const resolveArt = (i: (typeof items)[number]) =>
    i.art ?? (i.original && draft.images[i.original.id]) ?? i.original;
  const resolveName = (i: (typeof items)[number]) => draft.roles[i.id] || i.name;
  const resolveRefs = (id: string) => bindings(doc, draft, id);

  const proCast = buildLibraryRequestSpec({
    action: "cast",
    ready: true,
    pro: true,
    draft,
    items,
    shots,
    pictures,
    getItem,
    resolveArt,
    resolveName,
    resolveRefs,
  });
  assert.equal(proCast.fullCast, false);
  assert.equal(proCast.label, "智能编排");
  assert.deepEqual(proCast.options, ["role-1"]);

  const guideCast = buildLibraryRequestSpec({
    action: "cast",
    ready: true,
    pro: false,
    draft,
    items,
    shots,
    pictures,
    getItem,
    resolveArt,
    resolveName,
    resolveRefs,
  });
  assert.equal(guideCast.fullCast, true);
  assert.equal(guideCast.label, "智能匹配角色与场景");
  assert.deepEqual(guideCast.options, ["role-1", "scene-1"]);

  const styleSpec = buildLibraryRequestSpec({
    action: "style",
    item: items[0],
    ready: true,
    pro: true,
    draft,
    items,
    shots,
    pictures,
    getItem,
    resolveArt,
    resolveName,
    resolveRefs,
  });
  assert.equal(styleSpec.ratio, "3:4");
  assert.equal(styleSpec.studioKind, "角色");
  assert.deepEqual(
    styleSpec.inputs.map((a) => a.id),
    ["role-orig", "new-portrait"],
  );
  assert.match(styleSpec.prompt, /图片1：母版风格参考/);
  assert.match(styleSpec.prompt, /图片2：新人物身份/);
});

test("buildVideoRequestSpec 校验形态报错与缺失参考图，正常时组装完整视频规格", () => {
  const doc = makeFixture();
  const draft = initialCustom(doc);
  const items = catalog(doc, draft);
  const shot = doc.nodes.find((n) => n.id === "shot-1") as CanvasNode;
  const getItem = (id: string) => items.find((i) => i.id === id);
  const resolveArt = (i: (typeof items)[number]) => i.art ?? i.original;

  assert.throws(
    () =>
      buildVideoRequestSpec({
        shot,
        plan: { draft: doc },
        formErrors: ["切换时间非法"],
        refs: ["role-1"],
        getItem,
        resolveArt,
      }),
    /切换时间非法/,
  );

  assert.throws(
    () =>
      buildVideoRequestSpec({
        shot,
        plan: { draft: doc },
        formErrors: [],
        refs: ["missing-item"],
        getItem,
        resolveArt,
      }),
    /有未确认的参考图/,
  );

  const spec = buildVideoRequestSpec({
    shot,
    plan: { draft: doc },
    formErrors: [],
    refs: ["role-1", "scene-1"],
    getItem,
    resolveArt,
  });
  assert.equal(spec.action, "video");
  assert.equal(spec.duration, 12);
  assert.equal(spec.ratio, "16:9");
  assert.equal(spec.resolution, "1080p");
  assert.deepEqual(
    spec.inputs.map((a) => a.id),
    ["role-orig", "scene-orig"],
  );
});
