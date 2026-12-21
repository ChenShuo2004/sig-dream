import test from "node:test";
import assert from "node:assert/strict";
import { customize, initialCustom } from "../shared/master-custom.ts";
import { formPlan, planRecast, recast } from "../shared/studio-forms.ts";
import { catalog, bindings } from "../shared/studio-library.ts";
import type { CanvasDocument } from "../shared/types.ts";
const src = {
  nodes: ["张三", "李四", "古装", "战甲", "古装"]
    .map((label, k) => ({
      id: String(k),
      type: "image",
      data: {
        label,
        nodeType: "image",
        status: "completed",
        studioItem:
          k < 2
            ? { kind: "角色" }
            : { kind: "造型", owner: k === 4 ? "1" : "0" },
        outputAssets: [{ kind: "image", id: String(k), relativePath: k + ".png" }],
      },
    }))
    .concat([]),
  edges: [],
} as unknown as CanvasDocument;
for (const id of ["v", "other"])
  src.nodes.push({
    id,
    type: "video",
    position: { x: 0, y: 0 },
    data: {
      nodeType: "video",
      status: "idle",
      label: id,
      durationSec: 6,
      prompt: "张三走进门",
    },
  });
const cue = { from: "2", to: "3", start: 1.5, end: 4, method: "自然变身" };
const d = {
  ...initialCustom(src),
  refs: { v: ["2", "3"] },
  forms: { v: { "0": cue } },
};
const shot = src.nodes[5];
test("变身引用、时间及再次打开时的幂等性", () => {
  const { draft } = customize(src, d);
  assert.deepEqual(bindings(draft, {}, "v"), ["2", "3"]);
  assert.match(
    draft.nodes[5].data.prompt!,
    /@图片1（古装）.*1.5–4秒.*@图片2（战甲）/,
  );
  assert.equal(draft.nodes[6].data.prompt, "张三走进门");
  assert.equal(
    customize(draft, initialCustom(draft)).draft.nodes[5].data.prompt,
    draft.nodes[5].data.prompt,
  );
  assert.equal(shot.data.prompt, "张三走进门");
});
test("换角匹配同名造型，缺失时新建空位，不继承原图", () => {
  const { patch, missing } = recast(src, d, "0", "1");
  assert.deepEqual(missing, ["战甲"]);
  assert.equal(patch.refs.v[0], "4");
  assert.equal(patch.items[patch.refs.v[1]].art, undefined);
  assert.equal(patch.forms.v["1"].to, patch.refs.v[1]);
  const out = customize(src, { ...d, ...patch }).draft;
  assert.match(out.nodes[5].data.prompt!, /^李四走进门/);
  assert.equal(out.nodes[6].data.prompt, "张三走进门");
});
test("超时、逆序、缺图及重复出镜冲突", () => {
  for (const ids of [["3", "2"], ["2"]])
    assert.ok(formPlan(shot, d, catalog(src, d), ids).errors.length);
  assert.ok(
    formPlan(
      shot,
      { ...d, forms: { v: { "0": { ...cue, end: 7 } } } },
      catalog(src, d),
      d.refs.v,
    ).errors.length,
  );
  assert.throws(
    () => recast(src, { ...d, refs: { v: ["2", "3", "1"] } }, "0", "1"),
    /已有目标角色/,
  );
});
test("固定形态和镜内变身分镜独立，清除规则只移除自动描述", () => {
  const both = {
    ...d,
    refs: { ...d.refs, other: ["3"] },
    forms: { ...d.forms, other: { "0": { ...cue, from: "3" } } },
  };
  const out = customize(src, both).draft;
  assert.match(out.nodes[6].data.prompt!, /全镜保持@图片1（战甲）/);
  const reset = customize(out, {
    ...initialCustom(out),
    forms: { v: {} },
  }).draft;
  assert.equal(reset.nodes[5].data.prompt, "张三走进门");
  assert.deepEqual(bindings(reset, {}, "v"), ["2", "3"]);
  assert.equal(reset.nodes[6].data.prompt, out.nodes[6].data.prompt);
});
test("跨镜换人只创建一个待补图位置，保留其他图片的编号", () => {
  const many = { ...d, refs: { v: ["2", "3"], other: ["3", "2"] } };
  const { patch, missing } = recast(src, many, "0", "1");
  assert.deepEqual(missing, ["战甲"]);
  assert.deepEqual(patch.refs.other, [patch.refs.v[1], "4"]);
  assert.deepEqual(many.refs.other, ["3", "2"]);
});

const image = (id: string) => ({
  id, kind: "image" as const, name: id, relativePath: id + ".png", createdAt: "",
});

test("逐项改配不同名造型，未换的固定形态原人原图原台词保留", () => {
  const initial = {
    ...d,
    items: { suit: { kind: "造型" as const, id: "suit", name: "西装", owner: "1", art: image("suit") } },
    refs: { ...d.refs, other: ["0"] },
    forms: { ...d.forms, other: { "0": { ...cue, from: "0", to: "0" } } },
  };
  const before = structuredClone(initial);
  const choices = { "0": "0", "2": "suit", "3": "4" };
  const preview = planRecast(src, initial, "0", "1", choices);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.rows.length, 3);
  assert.deepEqual(preview.changed.map(s => s.n.id), ["v"]);
  const result = recast(src, initial, "0", "1", choices);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.patch.refs, { v: ["suit", "4"], other: ["0"] });
  assert.deepEqual(result.patch.forms.v, { "1": { ...cue, from: "suit", to: "4" } });
  assert.deepEqual(result.patch.forms.other, before.forms.other);
  assert.equal(result.patch.renames.other, undefined);
  const out = customize(src, { ...initial, ...result.patch }).draft;
  assert.match(out.nodes[5].data.prompt!, /^李四走进门.*\n.*@图片1（西装）.*1.5–4秒.*@图片2（古装）/);
  assert.equal(out.nodes[6].data.prompt, customize(src, initial).draft.nodes[6].data.prompt);
  assert.deepEqual(initial, before);
  assert.equal(recast(src, d, "0", "1", { "2": "2", "3": "3" }).count, 0);
});

test("同名重图必须明选，拒绝第三人、同镜合并和半段跨人变身", () => {
  const custom = { ...d, items: {
    twin: { id: "twin", kind: "造型" as const, name: "古装", owner: "1", art: image("twin") },
    unrelated: { id: "unrelated", kind: "造型" as const, name: "短裙", owner: "third", art: image("extra") },
  } };
  assert.match(planRecast(src, custom, "0", "1").errors.join(), /多个同名/);
  assert.throws(() => recast(src, custom, "0", "1"), /多个同名/);
  assert.throws(() => recast(src, custom, "0", "1", { "2": "unrelated" }), /失效/);
  assert.throws(() => recast(src, d, "0", "1", { "3": "4" }), /同一张图/);
  assert.throws(() => recast(src, d, "0", "1", { "3": "3" }), /变身前后/);
  assert.throws(() => recast(src, d, "0", "0"), /不同/);
  assert.throws(() => recast(src, d, "0", "unknown"), /有效/);
  const result = recast(src, custom, "0", "1", { "2": "twin", "3": "1" });
  assert.deepEqual(result.patch.refs.v, ["twin", "1"]);
  assert.equal(result.patch.forms.v["1"].to, "1");
});

test("基础形象、同名已有造型、仅传人像或风格图、不可读文件都要报告缺图", () => {
  const doc = structuredClone(src);
  delete doc.nodes[4].data.outputAssets;
  const config = { ...d, refs: { v: ["2", "3"], other: ["0"] }, items: {
    empty: { id: "empty", kind: "造型" as const, name: "战甲", owner: "1",
      photo: image("photo"), styleRef: image("style"), art: { ...image("bad"), relativePath: " " } },
  } };
  const result = recast(doc, config, "0", "1", {}, a => a.id === "1");
  assert.deepEqual(result.missingIds, ["1", "4", "empty"]);
  assert.deepEqual(result.patch.refs.v, ["4", "empty"]);
  const next = { ...config, ...result.patch };
  assert.equal(formPlan(shot, next, catalog(doc, next), next.refs.v).errors.filter(e => e.includes("缺图")).length, 2);
  const filled = { ...config, items: {
    ...config.items,
    "4": { kind: "造型" as const, id: "4", owner: "1", name: "古装", art: image("ready") },
    empty: { ...config.items.empty, art: image("repaired") },
  } };
  assert.deepEqual(recast(doc, filled, "0", "1").missingIds, []);
});

test("形态描述已使用最终名称，不重复替换角色名和图号", () => {
  const out = customize(src, {
    ...d, roles: { "0": "张三和同事" },
    textRules: [{ from: "1", to: "一" }, { from: "古装", to: "另一套" }],
  });
  const prompt = out.draft.nodes[5].data.prompt!;
  assert.match(prompt, /^张三和同事走进门\n【出镜形态】张三和同事起始为@图片1（古装）/);
  assert.deepEqual(out.changes.find(c => c.id === "v")?.matches.map(m => m.from), ["张三"]);
});

test("手动改配仅同步本镜唯一的造型名称，同镜多人共用名称不误改", () => {
  const doc = structuredClone(src);
  doc.nodes[5].data.prompt = "张三穿着古装。";
  const config = {
    ...d, items: {
      suit: { id: "suit", name: "西装", kind: "造型" as const, owner: "1", art: image("suit") },
      third: { id: "third", name: "古装", kind: "造型" as const, owner: "other-role", art: image("third") },
    },
  };
  for (const shared of [false, true]) {
    const input = shared ? { ...config, refs: { v: ["2", "3", "third"] } } : config;
    const { patch } = recast(doc, input, "0", "1", { "2": "suit" });
    const result = customize(doc, { ...input, ...patch });
    assert.equal(result.draft.nodes[5].data.prompt?.split("\n")[0], shared ? "李四穿着古装。" : "李四穿着西装。");
  }
});
