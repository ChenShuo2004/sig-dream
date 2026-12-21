import type { Custom } from "./master-custom.ts";
import { bindings, catalog, roleName, selectedArt, type Item } from "./studio-library.ts";
import type { AssetRef, CanvasDocument, CanvasNode } from "./types.ts";

export const sceneTitle = (label: string) =>
  label.replace(/^\d+[A-Za-z]?-\d+\s*[·:：_-]\s*/, "").trim();

export function isItemChanged(item: Item, d: Custom, originalIds: Set<string>) {
  if (!originalIds.has(item.id)) return true;
  const current = selectedArt(item, d.images);
  if (item.original && current && current.id !== item.original.id) return true;
  if (item.kind === "角色" && d.roles[item.id]?.trim() && d.roles[item.id].trim() !== roleName(item.name)) return true;
  return false;
}

export function planSceneReplace(
  src: CanvasDocument,
  d: Custom,
  oldId: string,
  targetId: string,
) {
  const items = catalog(src, d);
  const before = items.find(i => i.id === oldId && i.kind === "场景");
  const after = items.find(i => i.id === targetId && i.kind === "场景");
  if (!before || !after || oldId === targetId) throw Error("请选择两个不同的有效场景");

  const shots = src.nodes.filter(n => n.type === "video").map(n => ({
    n,
    ids: bindings(src, d, n.id),
  }));
  const changed = shots.filter(s => s.ids.includes(oldId));
  const errors: string[] = [];
  for (const { n, ids } of changed) {
    if (ids.includes(targetId)) {
      errors.push(n.data.label + " 已有目标场景，请先移除重复引用");
    }
  }
  const affectedStoryboards = items.filter(
    i => i.kind === "分镜图" && !i.art && i.parts?.includes(oldId),
  );
  return { before, after, changed, errors, items, affectedStoryboards };
}

export function replaceScene(
  src: CanvasDocument,
  d: Custom,
  oldId: string,
  targetId: string,
) {
  const { before, after, changed, errors, affectedStoryboards } = planSceneReplace(src, d, oldId, targetId);
  if (errors.length) throw Error(errors.join("；"));
  const refs = { ...d.refs };
  const renames = { ...d.renames };
  const fromShort = sceneTitle(before.name);
  const fromFull = before.name.trim();
  for (const { n, ids } of changed) {
    refs[n.id] = ids.map(id => (id === oldId ? targetId : id));
    const names = { ...renames[n.id] };
    for (const key of Object.keys(names)) {
      if (names[key] === oldId) names[key] = targetId;
    }
    if (fromShort && fromShort !== sceneTitle(after.name)) names[fromShort] = targetId;
    if (fromFull && fromFull !== after.name.trim()) names[fromFull] = targetId;
    renames[n.id] = names;
  }
  return {
    patch: { refs, renames },
    count: changed.length,
    shotIds: changed.map(s => s.n.id),
    affectedStoryboards,
  };
}

export function splitDualLookItems(
  role: Item,
  topAsset: AssetRef,
  bottomAsset: AssetRef,
  items: Item[],
  d: Custom,
) {
  const existing = items.filter(i => i.kind === "造型" && i.owner === role.id);
  const findOrCreate = (label: string, art: AssetRef, note: string): Item => {
    const hit = existing.find(i => i.name.trim() === label);
    return hit
      ? { ...hit, art, note: hit.note || note }
      : { id: "asset-" + crypto.randomUUID(), kind: "造型", owner: role.id, name: label, art, note };
  };
  const work = findOrCreate("办公装（上排）", topAsset, "从双造型图自动裁切上排，用于日常办公镜，防串衣");
  const formal = findOrCreate("礼服（下排）", bottomAsset, "从双造型图自动裁切下排，用于盛典/红毯镜，防串衣");
  return {
    work,
    formal,
    patch: {
      items: {
        ...d.items,
        [work.id]: work,
        [formal.id]: formal,
      },
    },
  };
}

const MALE_HINT = /(?:男|先生|帅哥|大叔|小伙|男士)/;
const FEMALE_HINT = /(?:女|女士|美女|女孩|少女|小姐|姐姐|阿姨)/;

export function roleTraitResidues(
  prompt: string,
  oldLabel: string,
  newLabel: string,
  newNote = "",
): string[] {
  const warnings: string[] = [];
  const nextText = newLabel + " " + newNote;
  const becameFemale = FEMALE_HINT.test(nextText) && !FEMALE_HINT.test(oldLabel);
  const becameMale = MALE_HINT.test(nextText) && !MALE_HINT.test(oldLabel);
  if (becameFemale) {
    const stale = ["他", "八字胡", "络腮胡", "胡须", "秃顶"].filter(w => prompt.includes(w));
    if (stale.length) {
      warnings.push("角色「" + newLabel + "」已改为女性，请复核正文中残留词：" + stale.join("、"));
    }
  } else if (becameMale) {
    const stale = ["她", "晚礼服裙", "长卷发", "耳环"].filter(w => prompt.includes(w));
    if (stale.length) {
      warnings.push("角色「" + newLabel + "」已改为男性，请复核正文中残留词：" + stale.join("、"));
    }
  }
  return warnings;
}

export function impactSummary(params: {
  src: CanvasDocument;
  d: Custom;
  items: Item[];
  shots: CanvasNode[];
  affectedSet: Set<string>;
  isApproved: (shot: CanvasNode) => boolean;
}) {
  const { src, d, items, shots, affectedSet, isApproved } = params;
  const originalIds = new Set(src.nodes.filter(n => n.type === "image").map(n => n.id));
  const changedRoles = items.filter(i => (i.kind === "角色" || i.kind === "造型") && isItemChanged(i, d, originalIds));
  const changedScenes = items.filter(i => i.kind === "场景" && isItemChanged(i, d, originalIds));
  const changedIds = new Set([...changedRoles, ...changedScenes].map(i => i.id));

  const needRender: CanvasNode[] = [];
  const reusable: CanvasNode[] = [];
  for (const shot of shots) {
    const isAffected = affectedSet.has(shot.id) || !shot.data.outputAssets?.length;
    if (!isApproved(shot) && isAffected) needRender.push(shot);
    else reusable.push(shot);
  }

  const staleStoryboards = items.filter(item => {
    if (item.kind !== "分镜图" || item.art) return false;
    if (item.parts?.some(partId => changedIds.has(partId))) return true;
    if (!item.parts?.length) {
      return shots.some(shot => {
        const ids = bindings(src, d, shot.id);
        if (!ids.includes(item.id)) return false;
        const oldIds = bindings(src, {}, shot.id);
        return ids.some(refId => changedIds.has(refId) || !oldIds.includes(refId));
      });
    }
    return false;
  });

  return {
    changedRoles,
    changedScenes,
    needRender,
    reusable,
    staleStoryboards,
  };
}
