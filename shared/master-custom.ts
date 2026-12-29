import { formPlan, type Cues } from "./studio-forms.ts";
import { applyShotEdit, type ShotEdit } from "./studio-shot.ts";
import { bindings, catalog, roleName, wire, type Library } from "./studio-library.ts";
import type { AssetRef, CanvasDocument } from "./types.ts";
import { compileMaster, type Mode, type Rule } from "./master-studio.ts";

export type Custom = Library & {
  shotEdits?: Record<string, ShotEdit>;
  forms?: Record<string, Cues>;
  renames?: Record<string, Record<string, string>>;
  videos?: Record<string, { asset: AssetRef; signature: string }>;
  company: string;
  original: string;
  textRules?: Pick<Rule, "from" | "to">[];
  intro: string;
  brief: string;
  name: string;
  logo?: AssetRef;
  photos: Record<string, AssetRef>;
  images: Record<string, AssetRef>;
  roles: Record<string, string>;
  scripts: Record<string, string>;
  mode: Mode;
};
export { roleName };

// Suggestions only. Keep the user's literal source text editable, including
// brands without a legal suffix. Search each field independently.
export function companyCandidates(src: CanvasDocument) {
  const names = new Set<string>();
  const chinese = /[\p{Script=Han}A-Za-z0-9·＆&（）()_-]{1,64}?(?:(?:股份)?有限(?:责任)?公司|股份公司|公司|合伙企业(?:（有限合伙）)?|(?:集团|工作室|事务所|研究[院所]|合作社|基金会|协会|医院|银行|大学|工厂)(?!股份|有限|公司))/gu;
  const english = /\b(?:[A-Z0-9][\w&.'-]*[ \t]+|&[ \t]+){1,8}(?:Co\.?,?\s*Ltd|Limited|Ltd|LLC|Inc|Corp|PLC)\b\.?/gu;
  for (const { data } of src.nodes) {
    const fields = [data.prompt, data.dialogueText, data.label, ...(data.scriptShots ?? []).flatMap(s =>
      [s.title, s.scene, s.visualPrompt, s.dialogue, ...(s.lines ?? []).map(line => line.text)])];
    for (const text of fields) {
      if (!text) continue;
      for (const match of text.matchAll(chinese)) {
        const prefix = text.slice(0, match.index);
        const value = /(?:公司|集团|工作室|事务所|银行)$/.test(prefix) ? match[0].replace(/^[与和及]/, "") : match[0];
        const name = value.replace(/^.*(?:欢迎来到|欢迎加入|欢迎光临|欢迎|祝贺|恭祝|走进|走出|来到|加入|来自|感谢|这里是|这是|主办方为|画面出现)|^(?:由|在|为|祝|向|到|从)/u, "");
        if (name.length > 2 && !/^(?:本|我|该|贵|我们|他们|一家|这家|客户|原|新)?(?:集团|公司|有限公司|工作室)$/.test(name)) names.add(name);
      }
      for (const [match] of text.matchAll(english)) names.add(match.replace(/^(?:Welcome|Hello|Visit|Join) /, ""));
    }
  }
  return [...names];
}

export function initialCustom(src: CanvasDocument): Custom {
  return {
    company: "",
    original: companyCandidates(src)[0] ?? "",
    textRules: [],
    intro: "",
    name: "",
    brief: "",
    photos: {},
    images: {},
    roles: {},
    scripts: {},
    mode: "智能",
  };
}
export function customize(src: CanvasDocument, d: Custom) {
  const items = catalog(src, d);
  const rules = [
    { from: d.original.trim(), to: d.company.trim() },
    ...(d.textRules ?? []).map(({ from, to }) => ({ from: from.trim(), to: to.trim() })),
    ...items.filter(i => d.roles[i.id]?.trim()).map(i => ({
      from: roleName(src.nodes.find(n => n.id === i.id)?.data.label ?? i.name),
      to: d.roles[i.id].trim(),
    })),
  ].filter((r) => r.from.trim() && r.to.trim() && r.from !== r.to);
  const scoped = Object.entries(d.renames ?? {}).flatMap(([node, names]) =>
    Object.entries(names).map(([from, id]) => ({
      node,
      from,
      to: d.roles[id] || roleName(items.find((i) => i.id === id)?.name ?? ""),
    })),
  );
  const copy = structuredClone(src);
  const dirty: string[] = [];
  wire(copy, d, dirty);
  const editErrors: Record<string, string> = {};
  for (const n of copy.nodes) {
    if (n.type !== "video") continue;
    const ids = bindings(src, d, n.id);
    for (const i of items) {
      if (!ids.includes(i.id) || !d.items?.[i.id] || i.kind === "角色") continue;
      const from = src.nodes.find(x => x.id === i.id)?.data.label;
      if (from && from !== i.name) scoped.push({ node: n.id, from, to: i.name });
    }
    const { prompt, error } = applyShotEdit(copy, n, d, dirty);
    if (error) editErrors[n.id] = error;
    let val = prompt;
    if (d.forms?.[n.id] || n.data.studioForms) {
      const { active, rows } = formPlan(n, d, items, ids);
      n.data.studioForms = active;
      const base = val.replace(/\n【出镜形态】[\s\S]*?【形态结束】/g, "");
      val = base + (rows.length
          ? "\n【出镜形态】" + rows.join("。") + "【形态结束】"
          : "");
    }
    if (val !== (n.data.prompt ?? "")) {
      n.data.prompt = val;
      dirty.push(n.id);
    }
  }
  const plan = compileMaster(
    copy,
    [...rules, ...scoped],
    d.mode,
    d.images,
    dirty,
    { preserveStoryStructure: true },
  );
  const byId = new Map(items.map(i => [i.id, i]));
  for (const n of plan.draft.nodes) {
    const item = byId.get(n.id);
    if (n.type === "image" && item && (n.data.studioItem || n.data.label !== item.name)) {
      // Preserve the resolved class when a rename removes the identifying code.
      n.data.studioItem = {
        ...(n.data.studioItem as object),
        kind: item.kind, kindSource: item.kindSource,
      };
    }
    if (n.type === "image" && d.roles[n.id]?.trim()) {
      if (!src.nodes.some((a) => a.id === n.id)) n.data.label = d.roles[n.id];
      if (n.data.studioItem)
        n.data.studioItem = {
          ...(n.data.studioItem as object),
          name: n.data.label,
        };
    }
    if (n.type === "video" && plan.affected.has(n.id)) {
      if (!n.data.model) n.data.mode = "reference-to-video";
    }
  }
  return { ...plan, editErrors };
}
export function parseAdaptation(raw: string, ids: string[]) {
  const start = raw.indexOf("["),
    end = raw.lastIndexOf("]");
  const rows: unknown = JSON.parse(raw.slice(start, end + 1));
  if (!Array.isArray(rows) || rows.length !== ids.length)
    throw Error("返回的镜头数与母版不一致");
  const out: Record<string, string> = {};
  for (const [i, r] of rows.entries()) {
    if (r?.index !== i + 1 || typeof r.prompt !== "string" || !r.prompt.trim())
      throw Error("镜头顺序或正文缺失，请检查 AI 结果");
    out[ids[i]] = r.prompt;
  }
  return out;
}
