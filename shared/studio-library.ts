import type { AssetRef, CanvasDocument } from "./types.ts";
import { classifyStudioItem, type Kind } from "./studio-classification.ts";
export { kinds, type Kind } from "./studio-classification.ts";
export type Item = {
  id: string;
  name: string;
  kind: Kind;
  kindSource?: "manual" | "entry" | "auto" | "fallback";
  owner?: string;
  group?: string;
  strength?: number;
  note?: string;
  parts?: string[];
  gala?: import("./gala-role.ts").GalaDraft;
  styleRef?: AssetRef;
  photo?: AssetRef;
  art?: AssetRef;
  original?: AssetRef;
  hidden?: boolean;
};
export type Library = {
  items?: Record<string, Item>;
  refs?: Record<string, string[]>;
};

// Only the selected picture is a shot input. A portrait/style reference is not a fallback.
export function selectedArt(i: Item, images?: Record<string, AssetRef>) {
  return i.art ?? (i.original && images?.[i.original.id]) ?? i.original;
}

export function usableImage(a?: AssetRef, unreadable?: (a: AssetRef) => boolean) {
  return a?.kind === "image" && !!a.relativePath?.trim() && !unreadable?.(a);
}

export function referenceName(item: Item, items: Item[], roles?: Record<string, string>) {
  const owner = item.owner && items.find(i => i.id === item.owner);
  return (owner ? (roles?.[owner.id] || roleName(owner.name)) + " · " : "") +
    (roles?.[item.id] || item.name);
}
export function catalog(src: CanvasDocument, d: Library) {
  const items: Item[] = [];
  const shotImages = new Set(src.nodes.flatMap(n =>
    (n.data.scriptShots ?? []).map(shot => shot.imageNodeId)));
  const seen = new Set<string>();
  for (const n of src.nodes) {
    if (n.type !== "image") continue;
    seen.add(n.id);
    const meta = n.data.studioItem as Partial<Item> | undefined;
    const edit = d.items?.[n.id];
    items.push(classifyStudioItem({
      ...meta, ...edit, id: n.id,
      name: edit?.name ?? meta?.name ?? n.data.label,
      kindSource: edit?.kindSource ?? (edit?.kind && edit.kind !== meta?.kind ? undefined : meta?.kindSource),
      original: n.data.outputAssets?.find(a => a.kind === "image"),
    }, n, shotImages.has(n.id)));
  }
  for (const i of Object.values(d.items ?? {}))
    if (i && !seen.has(i.id) && !i.original) items.push(classifyStudioItem(i));
  return items.filter((i) => !i.hidden);
}

// Only persist corrections to entries already in the draft. Never copy a
// whole canvas into localStorage, or mutate the template or a saved snapshot.
export function restoreLibrary<T extends Library>(src: CanvasDocument, draft: T): T {
  if (!draft.items) return draft;
  const items = { ...draft.items };
  for (const { id, kind, kindSource } of catalog(src, draft)) {
    const old = items[id];
    if (old && (old.kind !== kind || old.kindSource !== kindSource)) {
      items[id] = { ...old, kind, kindSource };
    }
  }
  return { ...draft, items };
}
export function bindings(src: CanvasDocument, d: Library, id: string) {
  const images = new Set(
    src.nodes
      .filter(
        (n) => n.type === "image",
      )
      .map((n) => n.id),
  );
  return (
    d.refs?.[id] ??
    src.edges
      .filter((e) => e.target === id && images.has(e.source))
      .map((e) => e.source)
  );
}
export function wire(src: CanvasDocument, d: Library, dirty: string[]) {
  if (!d.items && !d.refs) return;
  const items = catalog(src, d);
  let y = Math.min(0, ...src.nodes.map((n) => n.position?.y ?? 0));
  const x = Math.min(0, ...src.nodes.map((n) => n.position?.x ?? 0)) - 1200;
  for (const i of items) {
    const { art, original, photo, styleRef, gala, ...meta } = i;
    const n = src.nodes.find((n) => n.id === i.id);
    if (n) {
      if (d.items?.[i.id]) {
        n.data.studioItem = meta;
        n.data.label = i.name;
      }
      if (art && art.id !== original?.id) {
        n.data.outputAssets = [art];
        n.data.status = "completed";
        delete n.data.stale;
        delete n.data.staleReason;
        for (const e of src.edges) if (e.source === i.id) dirty.push(e.target);
      }
    } else if (art) {
      src.nodes.push({
        id: i.id,
        type: "image",
        position: { x, y },
        data: {
          nodeType: "image",
          label: i.name,
          studioItem: meta,
          status: "completed",
          outputAssets: [art],
        },
      });
      y += 540;
    }
  }
  for (const [id, refs] of Object.entries(d.refs ?? {})) {
    if (!src.nodes.some((n) => n.type === "video" && n.id === id)) continue;
    const prev = bindings(src, {}, id);
    if (JSON.stringify(prev) === JSON.stringify(refs)) continue;
    dirty.push(id);
    let k = 0;
    src.edges = src.edges.flatMap((e) =>
      e.target !== id || !prev.includes(e.source)
        ? [e]
        : k < refs.length
          ? [{ ...e, source: refs[k++] }]
          : [],
    );
    for (const source of refs.slice(k))
      src.edges.push({ id: "studio-" + source + "-" + id, source, target: id });
  }
  for (const i of Object.values(d.items ?? {}))
    if (i.hidden) {
      for (const e of src.edges) if (e.source === i.id) dirty.push(e.target);
      src.nodes = src.nodes.filter((n) => n.id !== i.id);
      src.edges = src.edges.filter(
        (e) => e.source !== i.id && e.target !== i.id,
      );
    }
}
export function parseAssignments(
  raw: string,
  ids: string[],
  options: string[],
  cast: boolean,
) {
  const rows = JSON.parse(
    raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1),
  );
  if (!Array.isArray(rows) || rows.length !== ids.length)
    throw Error("结果数量不符");
  return ids.map((id, k) => {
    const r = rows[k];
    if (
      r?.index !== k + 1 ||
      !Array.isArray(r.elements) ||
      !r.elements.every(
        (i: number) => Number.isInteger(i) && i >= 1 && i <= options.length,
      ) ||
      (cast && (typeof r.prompt !== "string" || !r.prompt.trim()))
    )
      throw Error("镜号、元素编号或剧本不正确");
    return {
      id,
      parts: [
        ...new Set<string>(r.elements.map((i: number) => options[i - 1])),
      ],
      prompt: cast ? String(r.prompt) : "",
    };
  });
}

export const roleName = (s: string) =>
  s.replace(/^角色\s*\d+\s*[·:：-]\s*/, "").trim();
