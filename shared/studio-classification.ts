import { findImageScenario } from "./image-scenarios.ts";
import type { Item } from "./studio-library.ts";
import type { CanvasNode } from "./types.ts";

export const kinds = ["角色", "造型", "场景", "道具", "分镜图"] as const;
export type Kind = (typeof kinds)[number];
type Candidate = Omit<Item, "kind"> & { kind?: Kind };

function classified(item: Candidate): item is Item {
  return !!item.kind && kinds.includes(item.kind);
}

const codes: Record<string, Kind> = {
  SH: "分镜图", C: "角色", S: "场景", P: "道具",
  W: "造型", O: "造型", LOOK: "造型", OUTFIT: "造型", COSTUME: "造型",
};

function codeKind(text: string): Kind | undefined {
  // 图2 · SH20B, v01_C03, file-S01-v03.png. Avoid hashes and e.g. DSC0123.
  const match = text.match(/(?:^|[^a-z0-9])(SH|C|S|P|W|O|LOOK|OUTFIT|COSTUME)[ _-]?\d{1,3}[a-z]?(?![a-z0-9])/i);
  if (match) return codes[match[1].toUpperCase()];
}

function titleKind(text: string): Kind | undefined {
  if (/分镜|首帧|尾帧|关键帧|原片定位|实帧|镜头(?:图|画面|\s*\d)|第\s*\d+\s*镜|\b(?:storyboard|shot|keyframe|frame)\b/i.test(text)) return "分镜图";
  if (/造型|服装|服饰|妆造|换装|穿搭|衣着|装扮|\b(?:costume|outfit|wardrobe|look)\b/i.test(text)) return "造型";
  if (/角色特写|群像|六人|七人|冲锋|片名|庆祝|讨论|背影/.test(text)) return "分镜图";
  if (/角色|人物设定|人物小传|人物描述|定妆|主演|肖像|人像|头像|\b(?:character|actor|portrait)\b/i.test(text)) return "角色";
  if (/道具|物品|物件|产品|标志|logo|\b(?:prop|item|product)\b/i.test(text)) return "道具";
  if (/场景|空景|空镜|布景|环境|空间|背景图|\b(?:scene|location|background|environment)\b/i.test(text)) return "场景";
}

function subjectKind(text: string): Kind | undefined {
  if (/\d+[a-z]?-\d+.*老板/i.test(text)) return "分镜图";
  if (/人物|男子|女子|男孩|女孩|男士|女士|少年|少女|父亲|母亲|女儿|儿子|老人|小孩|同事|老板|男主|女主|男人|女人|主角/.test(text)) return "角色";
  if (/西装|礼服|工装|办公装|常服|古装|校服|制服|衬[衣衫]|外套|连衣裙|战甲/.test(text)) return "造型";
  if (/奖杯|邀请票|邀请函|徽章|钥匙|手表|背包|雨伞|行李箱|道具|手机|水杯|宝剑/.test(text)) return "道具";
  if (/屋顶|幕墙|办公室|工作台|会场|会议室|大厅|走廊|长廊|隧道|通道|入口|影院|电影院|舞台|大道|客厅|教室|房间|卧室|街道|街景|山谷|海滩|城市|时空门|主视觉/.test(text)) return "场景";
}

function inferKind(item: Candidate, node: CanvasNode | undefined, shotImage: boolean): Kind | undefined {
  const a = item.original ?? item.art;
  const data = node?.data;
  if (item.owner) return "造型";
  if (shotImage || item.parts?.length) return "分镜图";
  const preset = findImageScenario(data?.imageScenarioId);
  if (preset?.category === "storyboard") return "分镜图";
  if (preset?.category === "space" || preset?.id === "scene-concept-sheet") return "场景";
  if (preset?.id === "product-concept-sheet") return "道具";
  if (preset?.category === "sheet" || preset?.id === "portrait-texture") return "角色";

  // Asset category is independent of media kind. "image" and the executor's
  // default first_frame role are not evidence for any particular library.
  if (a?.category === "item") return "道具";
  if (a?.category === "character" || a?.role === "character") return "角色";
  const label = (data?.label || item.name || "").normalize("NFKC").trim();
  // Adaptation uses S01 首帧 for a shot, unlike S01 · 城市屋顶.
  if (/^(?:分镜|镜头|S\d+\s*首帧)/i.test(label)) return "分镜图";
  if (/^(?:造型|服装|妆造|换装)/.test(label)) return "造型";
  const named = codeKind(label) ?? titleKind(label) ?? codeKind(item.name) ?? titleKind(item.name);
  if (named) return named;
  const file = [a?.name, a?.relativePath?.split(/[/\\]/).pop()].filter(Boolean).join(" ");
  // Generated UUID segments and internal ids like "look0" aren't asset codes.
  const id = /^(?:[a-z]+\d+[_-])?(?:SH|C|S|P|W|O)\d{2,3}[a-z]?$/i.test(item.id) ? item.id : "";
  const code = codeKind(file) ?? codeKind(id);
  if (code) return code;
  if (a?.category === "scene" || a?.role === "scene") return "场景";
  if (a?.relativePath?.startsWith("assets/characters/")) return "角色";
  // Do not search the whole generation prompt: it often lists every reference.
  const task = data?.prompt?.match(/^(?:【任务】)?(?:请)?(?:制作|生成|绘制)?(?:一张)?(角色|造型|服装|道具|物品|场景|分镜图?)/)?.[1];
  return titleKind(task ?? "") ?? subjectKind(label) ?? subjectKind(item.name) ??
    titleKind(file.replaceAll("_", " ")) ?? subjectKind(file);
}

// Before kindSource, an edit to any field copied the entire inferred item.
// A scene differing from the old default is evidence of an intentional edit.
function wasSceneDefault(item: Candidate, node?: CanvasNode) {
  const name = node?.data.label ?? item.name;
  const meta = node?.data.studioItem as Partial<Item> | undefined;
  if (meta?.kind && meta.kind !== item.kind) return false;
  if (item.group || /^scene-|^asset-[a-f0-9]{8}-/i.test(item.id)) return false;
  return item.original?.category !== "character" &&
    !/^角色\s*\d+|人物设定|角色设定|奖杯|邀请票|产品|道具|标志|Logo|六人|七人|老板|群像|人物|冲锋|片名|庆祝|讨论|背影|角色特写/i.test(name);
}

export function classifyStudioItem(item: Candidate, node?: CanvasNode, shotImage = false): Item {
  if (classified(item) && item.kindSource !== "fallback") {
    if (item.kind !== "场景" || item.kindSource === "manual" || item.kindSource === "entry") return item;
    if (!item.kindSource && !wasSceneDefault(item, node)) return item;
  }
  const kind = inferKind(item, node, shotImage);
  if (kind) return { ...item, kind, kindSource: "auto" };
  if (classified(item)) return item;
  // Unidentified images remain visible as provisional frames, never as sets.
  return { ...item, kind: "分镜图", kindSource: "fallback" };
}
