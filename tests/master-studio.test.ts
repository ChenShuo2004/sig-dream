import test from "node:test";
import assert from "node:assert/strict";
import { compileMaster } from "../shared/master-studio.ts";
import type { CanvasDocument } from "../shared/types.ts";

const source = {
  nodes: ["群像", "舞台", "空镜"].map((label, i) => ({
    id: String(i),
    data: {
      label,
      status: "completed",
      outputText: "旧版",
      ...(i
        ? {}
        : {
            prompt: "甲和乙",
            inputAssets: Array.from("甲乙丙丁戊己", (id) => ({
              kind: "image",
              name: id,
              id,
            })),
            scriptShots: [
              {
                characters: ["甲"],
                camera: "甲右侧推进",
                durationSec: 6,
                lines: [{ speakerName: "甲", text: "乙" }],
              },
            ],
          }),
    },
  })),
  edges: [{ source: "0", target: "1" }],
} as unknown as CanvasDocument;
const rules = [
  { from: "甲", to: "乙" },
  { from: "乙", to: "丙" },
];
test("六人群像只换指定参考图，清理下游，保留原图及未关联空镜", () => {
  const original = structuredClone(source);
  const { draft, affected } = compileMaster(source, rules, "智能", {
    乙: { kind: "image", name: "新图", id: "新", createdAt: "", relativePath: "new.png" },
  });
  assert.deepEqual(source, original);
  assert.deepEqual([...affected], ["0", "1"]);
  assert.equal(
    draft.nodes[0].data.inputAssets?.map((x) => x.id).join(""),
    "甲新丙丁戊己",
  );
  assert.equal(draft.nodes[0].data.prompt, "乙和丙");
  assert.equal(draft.nodes[1].data.outputText, undefined);
  assert.equal(draft.nodes[2].data.outputText, "旧版");
});
for (const mode of ["严格", "智能", "自由"] as const)
  test(mode + "字段范围", () => {
    const shot = compileMaster(source, rules, mode).draft.nodes[0].data
      .scriptShots![0];
    assert.equal(shot.durationSec, 6);
    assert.equal(shot.camera, mode === "自由" ? "乙右侧推进" : "甲右侧推进");
    assert.equal(shot.lines![0].speakerName, mode === "严格" ? "甲" : "乙");
  });

import { editBlock } from "../shared/master-studio.ts";
test("新增部门保留共享输入、对白时间和内部连线，移除后无悬空引用", () => {
  const doc = structuredClone(source);
  doc.nodes.forEach((n, i) => (n.position = { x: i * 100, y: 10 }));
  const shot = doc.nodes[0].data.scriptShots![0];
  Object.assign(shot, {
    id: "s",
    title: "人物",
    imageNodeId: "1",
    videoNodeId: "2",
    index: 1,
  });
  doc.edges.push({ id: "e", source: "1", target: "2" });
  assert.throws(() => editBlock(doc, ["1"], "市场部", "m"));
  const copy = editBlock(doc, ["1", "2"], "市场部", "m").canvas;
  assert.equal(copy.nodes.length, 5);
  assert.equal(copy.nodes[1].data.outputText, "旧版");
  assert.equal(copy.nodes[3].data.outputText, undefined);
  assert.equal(doc.nodes.length, 3);
  assert.equal(copy.nodes[0].data.scriptShots![1].videoNodeId, "m-2");
  assert.deepEqual(copy.nodes[0].data.scriptShots![1].lines, shot.lines);
  assert.ok(copy.edges.some((e) => e.source === "0" && e.target === "m-1"));
  assert.ok(copy.edges.some((e) => e.source === "m-1" && e.target === "m-2"));
  const back = editBlock(copy, ["m-1", "m-2"], "", "x", true).canvas;
  assert.deepEqual(back.edges, doc.edges);
  assert.deepEqual(
    back.nodes[0].data.scriptShots,
    doc.nodes[0].data.scriptShots,
  );
});
test("替换独立角色图时保留新图，只重置相连视频", () => {
  const d = structuredClone(source);
  d.nodes[0].data.nodeType = "image";
  d.nodes[0].data.outputAssets = [
    { id: "old", kind: "image", name: "角色", createdAt: "", relativePath: "old.png" },
  ];
  const { draft } = compileMaster(d, [], "智能", {
    old: { id: "new", kind: "image", name: "新角色", createdAt: "", relativePath: "new.png" },
  });
  assert.equal(draft.nodes[0].data.outputAssets?.[0].id, "new");
  assert.equal(draft.nodes[1].data.outputText, undefined);
  assert.equal(draft.nodes[2].data.outputText, "旧版");
  assert.equal(d.nodes[0].data.outputAssets![0].id, "old");
});

import {
  companyCandidates,
  customize,
  initialCustom,
  parseAdaptation,
} from "../shared/master-custom.ts";
test("企业名、手改分镜与角色图联动，原图和未改镜头保留", () => {
  const d = structuredClone(source);
  d.nodes[0].type = d.nodes[0].data.nodeType = "image";
  d.nodes[0].data.label = "角色 01 · 老板";
  d.nodes[0].data.outputAssets = [
    { id: "a", kind: "image", name: "老板", relativePath: "a", createdAt: "" },
  ];
  d.nodes[1].type = "video";
  d.nodes[1].data.prompt = "有温度科技有限公司";
  const cfg = initialCustom(d);
  cfg.company = "甲公司";
  cfg.scripts["1"] = "老板走出有温度科技有限公司";
  cfg.roles["0"] = "导演";
  cfg.images.a = { ...d.nodes[0].data.outputAssets[0], id: "b" };
  const plan = customize(d, cfg);
  assert.equal(plan.draft.nodes[1].data.prompt, "导演走出甲公司");
  assert.equal(plan.draft.nodes[0].data.outputAssets![0].id, "b");
  assert.equal(d.nodes[1].data.prompt, "有温度科技有限公司");
  assert.equal(plan.draft.nodes[2].data.outputText, "旧版");
});
test("改编结果缺镜、乱序时拒绝覆盖", () => {
  assert.throws(() => parseAdaptation("[]", ["a"]));
  assert.throws(() => parseAdaptation('[{"index":2,"prompt":"xx"}]', ["a"]));
  assert.equal(
    parseAdaptation('[{"index":1,"prompt":"台词"}]', ["a"]).a,
    "台词",
  );
});

import {
  catalog,
  bindings,
  parseAssignments,
} from "../shared/studio-library.ts";
test("新增角色和两套造型，仅换指定镜头，保留参考顺序与身份", () => {
  const art = {
    id: "base",
    kind: "image" as const,
    name: "原",
    relativePath: "a",
    createdAt: "",
  };
  const doc = {
    nodes: ["a", "b", "v1", "v2"].map((id, j) => ({
      id,
      type: j < 2 ? "image" : "video",
      position: { x: 0, y: 0 },
      data: {
        label: j ? "全景" : "角色 01 · 甲",
        nodeType: j < 2 ? "image" : "video",
        status: "completed",
        outputAssets: [art],
      },
    })),
    edges: [
      { source: "a", target: "v1" },
      { source: "b", target: "v1" },
      { source: "a", target: "v2" },
    ],
  } as unknown as CanvasDocument;
  const d = initialCustom(doc);
  d.items = {
    p: { id: "p", name: "新演员", kind: "角色", art },
    s: {
      id: "s",
      kind: "造型",
      name: "西装",
      owner: "p",
      art: { ...art, id: "s" },
    },
    t: {
      id: "t",
      kind: "造型",
      name: "唐装",
      owner: "p",
      art: { ...art, id: "t" },
    },
  };
  d.refs = { v1: ["s", "b"] };
  const p = customize(doc, d);
  assert.deepEqual(bindings(p.draft, {}, "v1"), ["s", "b"]);
  assert.deepEqual(bindings(doc, {}, "v1"), ["a", "b"]);
  assert.equal(p.affected.has("v2"), false);
  assert.equal(catalog(p.draft, {}).filter((x) => x.owner === "p").length, 2);
  assert.equal(p.draft.nodes.length, 7);
});
test("识别候选允许人工选空，拒绝未知编号与空剧本", () => {
  assert.deepEqual(
    parseAssignments(
      '[{"index":1,"elements":[2,2]}]',
      ["f"],
      ["a", "b"],
      false,
    )[0].parts,
    ["b"],
  );
  assert.throws(() =>
    parseAssignments('[{"index":1,"elements":[0]}]', ["f"], ["a"], false),
  );
  assert.throws(() =>
    parseAssignments('[{"index":1,"elements":[]}]', ["f"], [], true),
  );
});

test("三格上传在五类素材中独立保存，参考图不会变成成片素材", () => {
  const asset = (id: string) => ({ id, name:id, relativePath:id+".png", kind:"image" as const, createdAt:"" });
  const doc = {nodes:[{ id:"base", type:"image", position:{x:0,y:0}, data:{
    label:"角色 01 · 原角色",nodeType:"image",status:"completed",outputAssets:[asset("original")]
  }}],edges:[]} as unknown as CanvasDocument;
  const draft = initialCustom(doc);
  draft.items = {base:{id:"base",name:"原角色",kind:"角色",styleRef:asset("custom-style"),photo:asset("portrait")}};
  for (const kind of ["角色","造型","场景","道具","分镜图"] as const) {
    draft.items[kind]={id:kind,kind,name:kind,styleRef:asset("style-"+kind),photo:asset("photo-"+kind),art:asset("used-"+kind)};
  }
  const saved = JSON.parse(JSON.stringify(draft));
  const items = catalog(doc,saved);
  assert.equal(items.length,6);
  assert.equal(items[0].original?.id,"original");
  assert.equal(items[0].styleRef?.id,"custom-style");
  const result = customize(doc,saved).draft;
  for (const i of items.slice(1)) {
    assert.equal(i.photo?.id,"photo-"+i.kind);
    assert.equal(i.styleRef?.id,"style-"+i.kind);
    assert.equal(result.nodes.find(n=>n.id===i.id)?.data.outputAssets?.[0].id,"used-"+i.kind);
  }
  assert.doesNotMatch(JSON.stringify(result),/portrait|style-|photo-/);
  assert.equal(doc.nodes.length,1);
  assert.equal(doc.nodes[0].data.outputAssets?.[0].id,"original");
});

test("从不同字段识别非标准公司名、机构和中英文品牌，候选去重", () => {
  const doc = structuredClone(source);
  doc.nodes[0].data.prompt = "欢迎来到厦门清风餐饮管理股份有限公司，祝贺漫山花艺工作室！";
  doc.nodes[0].data.dialogueText = "远洋（中国）物流有限责任公司，晨光设计事务所，漫山花艺工作室";
  doc.nodes[0].data.scriptShots![0].visualPrompt = "海星集团，Acme Co., Ltd. 和 North Star LLC";
  assert.deepEqual(companyCandidates(doc), [
    "厦门清风餐饮管理股份有限公司", "漫山花艺工作室", "远洋（中国）物流有限责任公司",
    "晨光设计事务所", "海星集团", "Acme Co., Ltd.", "North Star LLC",
  ]);
  assert.equal(initialCustom(doc).original, "厦门清风餐饮管理股份有限公司");
  assert.equal(initialCustom(source).original, "");
});

test("自由指定无后缀原文，多条规则同时作用且只替换一次，旧草稿可用", () => {
  const doc = structuredClone(source);
  doc.nodes[0].data.prompt = "逐光计划，逐光计划·厦门，KAI 和 KAITO。";
  const draft = initialCustom(doc);
  draft.original = "逐光计划";
  draft.company = "KAI";
  draft.textRules = [
    { from: "逐光计划·厦门", to: "上海发布会" },
    { from: " KAI ", to: " 新名称 " },
    { from: "厦门", to: "" },
  ];
  const plan = customize(doc, draft);
  assert.equal(plan.draft.nodes[0].data.prompt, "KAI，上海发布会，新名称 和 KAITO。");
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0].matches.length, 3);
  delete draft.textRules;
  assert.equal(customize(doc, draft).draft.nodes[0].data.prompt, "KAI，KAI·厦门，KAI 和 KAITO。");
});

test("中文短词避开姓名和词内子串，英文数字避开标识符，保护图片编号", () => {
  const doc = structuredClone(source);
  const prompt = "张三和张三丰、小张三，张三走进门。王、王总、老王。OpenAI AI AI_2 AIGC AI3，@图片1 @image1 1 11 1a。";
  doc.nodes[0].data.prompt = prompt;
  const result = compileMaster(doc, [
    { from: "张三", to: "李四" }, { from: "王", to: "赵" },
    { from: "AI", to: "模型" }, { from: "1", to: "一" },
  ], "智能");
  const after = "李四和张三丰、小张三，李四走进门。赵、王总、老王。OpenAI 模型 AI_2 AIGC AI3，@图片1 @image1 一 11 1a。";
  assert.equal(result.draft.nodes[0].data.prompt, after);
  const [change] = result.changes;
  assert.equal(change.field, "prompt");
  assert.equal(change.before, prompt);
  assert.equal(change.after, after);
  assert.deepEqual(change.matches.map(m => prompt.slice(m.start, m.end)), ["张三", "张三", "王", "AI", "1"]);
  const unchanged = compileMaster(doc, [{ from: "Open", to: "假" }, { from: "张", to: "李" }], "智能");
  assert.deepEqual(unchanged.changes, []);
  assert.equal(unchanged.affected.size, 0);
  assert.deepEqual(unchanged.draft, doc);
});

test("作用域优先且不依赖书写次序，明细定位到每个分镜、角色和对白", () => {
  const doc = structuredClone(source);
  const shot = doc.nodes[0].data.scriptShots![0];
  shot.videoNodeId = "1";
  doc.nodes[0].data.prompt = "🙂 C++、[a.b]、[a.b]。";
  const result = compileMaster(doc, [
    { from: "甲", to: "本镜", node: "1" }, { from: "甲", to: "全局" },
    { from: "C++", to: "$&" }, { from: "[a.b]", to: "$1" }, { from: "乙", to: "乙" },
  ], "智能", {}, [], { preserveStoryStructure: true });
  assert.equal(result.draft.nodes[0].data.prompt, "🙂 $&、$1、$1。");
  assert.deepEqual(result.changes.map(c => c.field),
    ["prompt", "scriptShots[0].characters[0]", "scriptShots[0].lines[0].speakerName"]);
  assert.equal(result.changes[0].matches[0].start, 3);
  assert.equal(result.changes[2].after, "本镜");
  assert.deepEqual([...result.affected], ["0", "1"]);
});

test("机构后接公司全称时保留完整后缀，原文位于另一家公司的名称中时跳过", () => {
  const doc = structuredClone(source);
  doc.nodes[0].data.prompt = "和美银行股份有限公司、星河物流有限公司、深圳星河物流有限公司。";
  assert.deepEqual(companyCandidates(doc), ["和美银行股份有限公司", "星河物流有限公司", "深圳星河物流有限公司"]);
  const plan = compileMaster(doc, [{ from: "星河物流有限公司", to: "新公司" }], "智能");
  assert.equal(plan.draft.nodes[0].data.prompt, "和美银行股份有限公司、新公司、深圳星河物流有限公司。");
});
