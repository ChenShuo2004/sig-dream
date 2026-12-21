import { libVideoFormat, libVideoProblem } from "./studio-channel.ts";
import { roleTraitResidues } from "./studio-coordination.ts";
import type { Custom } from "./master-custom.ts";
import { hasTextMatch } from "./master-studio.ts";
import { bindings, catalog, referenceName, roleName, selectedArt, usableImage, type Item } from "./studio-library.ts";
import { shotDialogue, shotScript } from "./studio-shot.ts";
import type { AssetRef, CanvasDocument, CanvasNode, ModelDescriptor } from "./types.ts";

export function imageLimit(model?: ModelDescriptor) {
  const limit = model?.capabilities?.maxInputImages;
  return !model || /magi[- ]?2/i.test(model.id) ? Math.min(limit ?? 10, 10) : limit;
}

export function referenceProblems(prompt: string, count: number, model?: ModelDescriptor) {
  const issues = new Set<string>();
  const max = imageLimit(model);
  if (!count) issues.add("缺少参考图，请至少添加一张使用图");
  if (max !== undefined && count > max) {
    const name = !model || /magi[- ]?2/i.test(model.id) ? "MAGI-2" : model.displayName || model.id;
    issues.add(name + " 最多 " + max + " 张参考图，当前 " + count + " 张");
  }
  for (const [token, number] of prompt.matchAll(/[@＠]\s*(?:图片?|image)\s*([-+]?\d*(?:\.\d+)?)/gi)) {
    if (!/^[1-9]\d*$/.test(number) || Number(number) > count) {
      issues.add(token.trim() + " 引用无效，请使用 @图片1 至 @图片" + count);
    }
  }
  return [...issues];
}

type Reference = { name: string; asset?: AssetRef };
export function shotSnapshot(doc: CanvasDocument, n: CanvasNode, ids: string[], items: Item[], d?: Custom) {
  const row = shotScript(doc, n.id);
  const refs: Reference[] = ids.map(id => {
    const i = items.find(x => x.id === id);
    const asset = i && selectedArt(i, d?.images);
    const name = i ? referenceName(i, items, d?.roles) : "失效引用";
    return { name, asset };
  });
  for (const a of n.data.inputAssets ?? []) {
    if (a.kind === "image") refs.push({ name: a.name, asset: a });
  }
  return {
    prompt: n.data.prompt ?? "",
    plot: row?.visualPrompt ?? "",
    dialogue: shotDialogue(n, row),
    duration: n.data.durationSec ?? 15,
    refs,
  };
}

export type ShotSnapshot = ReturnType<typeof shotSnapshot>;
export function inspectShot(params: {
  src: CanvasDocument;
  draft: CanvasDocument;
  custom: Custom;
  shot: CanvasNode;
  items: Item[];
  originalItems?: Item[];
  errors: string[];
  model?: ModelDescriptor;
  unreadable?: (asset: AssetRef) => boolean;
}) {
  const { src, draft, custom: d, shot, items, model, unreadable } = params;
  const original = params.originalItems ?? catalog(src, {});
  const id = shot.id;
  const next = draft.nodes.find(x => x.id === id) ?? shot;
  const ids = bindings(src, d, id);
  const oldIds = bindings(src, {}, id);
  const before = shotSnapshot(src, shot, oldIds, original);
  const after = shotSnapshot(draft, next, ids, items, d);
  const errors = [...params.errors];
  const warnings: string[] = [];
  const row = shotScript(draft, id);
  const text = [after.prompt, after.dialogue, after.plot, next.data.dialogueText,
    next.data.speakerName, row?.scene, row?.dialogue, row?.title, ...row?.characters ?? []].join("\n");
  if (!after.prompt.replace(/【出镜形态】[\s\S]*?【形态结束】/g, "").trim()) errors.push("请填写本镜提示词");
  if (!Number.isInteger(after.duration) || after.duration < 1) errors.push("时长须为正整数秒");
  if (model?.providerId === "libtv") {
    const issue = libVideoProblem(after.duration, libVideoFormat(next.data.aspectRatio).ratio, after.prompt);
    if (issue) errors.push(issue);
  }
  errors.push(...referenceProblems(after.prompt, after.refs.length, model));
  after.refs.forEach(({ name, asset }, j) => {
    const item = items.find(x => x.id === ids[j]);
    const label = "@图片" + (j + 1) + " · " + name;
    if (!usableImage(asset, unreadable)) {
      errors.push(label + " 缺图或图片不可读");
    }
    if (item?.kind === "造型" && !items.some(x => x.kind === "角色" && x.id === item.owner)) {
      errors.push(label + " 未指定所属角色");
    }
    if (item?.kind === "分镜图" && !item.art && item.parts?.some(part => {
      const x = items.find(i => i.id === part);
      return !x || (x.art ?? (x.original && d.images[x.original.id]) ?? x.original)?.id !== x.original?.id;
    })) errors.push(label + " 关联素材已变，请先重绘或指定使用图");
    if (item?.kind === "分镜图" && !item.art && !item.parts?.length) {
      const hasReplacedSubject = ids.some(refId => {
        const refItem = items.find(x => x.id === refId);
        if (!refItem || !["角色", "造型", "场景"].includes(refItem.kind)) return false;
        const current = selectedArt(refItem, d.images);
        return !refItem.original || (current && current.id !== refItem.original.id) || !oldIds.includes(refId);
      });
      if (hasReplacedSubject) {
        warnings.push(label + " 仍为原母版分镜图且未识别元素，换人或换场景后可能保留旧画面，建议先识别元素并重绘分镜图");
      }
    }
  });

  // A replacement containing the original name is legitimate. Check only the
  // remaining occurrences, and never infer that every unedited role is stale.
  function residue(from: string, to: string, label: string) {
    from = from.trim();
    to = to.trim();
    if (!from || from === to) return;
    const rest = to ? text.replaceAll(to, " ") : text;
    if (hasTextMatch(rest, from)) warnings.push("疑似残留" + label + "「" + from + "」");
  }
  if (d.company.trim() && d.company.trim() !== d.original.trim()) {
    residue(d.original, d.company, "原品牌");
    const short = d.original.trim().replace(/(?:股份)?有限(?:责任)?公司$/, "");
    if (short.length >= 2 && !text.includes(d.original)) residue(short, d.company, "原品牌");
  }
  const targets = new Set([d.company.trim(), ...(d.textRules ?? []).map(r => r.to.trim())]);
  for (const { from, to } of d.textRules ?? []) {
    if (to.trim() && !targets.has(from.trim())) residue(from, to, "原文");
  }
  for (const [from, target] of Object.entries(d.renames?.[id] ?? {})) {
    const dest = items.find(i => i.id === target);
    const destName = d.roles[target] || roleName(dest?.name ?? "");
    residue(from, destName, dest?.kind === "造型" ? "原造型" : dest?.kind === "场景" ? "原场景" : "原人名");
    if (dest?.kind === "角色") {
      warnings.push(...roleTraitResidues(after.prompt, from, destName, dest.note));
    }
  }
  for (const item of [...original, ...items.filter(i => !original.some(x => x.id === i.id))]) {
    if (item.kind !== "角色") continue;
    const used = (list: string[], all: Item[]) => list.some(k => k === item.id || all.find(x => x.id === k)?.owner === item.id);
    const removed = d.items?.[item.id]?.hidden || (used(oldIds, original) && !used(ids, items));
    if (removed || d.roles[item.id]?.trim()) residue(roleName(item.name), removed ? "" : d.roles[item.id], "原人名");
    if (!removed && used(ids, items)) {
      const nextName = d.roles[item.id]?.trim() || roleName(item.name);
      const liveItem = items.find(x => x.id === item.id);
      if (liveItem && (nextName !== roleName(item.name) || (liveItem.art && liveItem.art.id !== item.original?.id))) {
        warnings.push(...roleTraitResidues(after.prompt, roleName(item.name), nextName, liveItem.note));
      }
    }
  }
  if (before.prompt === after.prompt && /[@＠]\s*(?:图|image)/i.test(after.prompt) &&
      oldIds.some((key, j) => ids[j] !== key)) warnings.push("参考顺序有改动，提示词未变，请核对图号对应的素材");
  return {
    before, after, errors: [...new Set(errors)], warnings: [...new Set(warnings)],
    limit: imageLimit(model),
  };
}
export type ShotReport = ReturnType<typeof inspectShot>;
