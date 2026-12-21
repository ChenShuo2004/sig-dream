import type { AssetRef, CanvasDocument, CanvasNode } from "./types.ts";
import { bindings, catalog, referenceName, roleName, selectedArt, usableImage, type Item } from "./studio-library.ts";
import type { Custom } from "./master-custom.ts";

export type Cue = {
  from: string;
  to: string;
  start: number;
  end: number;
  method: string;
};
export type Cues = Record<string, Cue>;
export function cues(n: CanvasNode, d: Custom): Cues {
  return d.forms?.[n.id] ?? (n.data.studioForms as Cues | undefined) ?? {};
}
export function family(items: Item[], role: string) {
  return items.filter(
    (i) => i.id === role || (i.kind === "造型" && i.owner === role),
  );
}
export function formPlan(
  n: CanvasNode,
  d: Custom,
  items: Item[],
  ids: string[],
) {
  const rows: string[] = [],
    errors: string[] = [];
  const active = cues(n, d);
  for (const [role, c] of Object.entries(active)) {
    const group = family(items, role);
    const a = group.find((i) => i.id === c.from),
      b = group.find((i) => i.id === c.to);
    const who = items.find((i) => i.id === role && i.kind === "角色");
    if (
      !who ||
      !a ||
      !b ||
      !ids.includes(c.from) ||
      !ids.includes(c.to) ||
      (c.from !== c.to && ids.indexOf(c.from) > ids.indexOf(c.to))
    ) {
      errors.push("形态引用已变化，请重新设置或清除");
      continue;
    }
    const name = d.roles[role] || roleName(who.name);
    for (const item of new Set([a, b])) {
      if (!usableImage(selectedArt(item, d.images))) {
        errors.push("@图片" + (ids.indexOf(item.id) + 1) + " · " + referenceName(item, items, d.roles) + " 缺图或图片不可读");
      }
    }
    const desc = (i: Item) =>
      "@图片" +
      (ids.indexOf(i.id) + 1) +
      "（" +
      (i.id === role ? "基础形象" : i.name) +
      (i.note ? "，" + i.note : "") +
      "）";
    if (c.from === c.to) rows.push(name + "全镜保持" + desc(a));
    else {
      if (
        !(
          c.start >= 0 &&
          c.end > c.start &&
          c.end <= (n.data.durationSec ?? 15)
        )
      )
        errors.push(
          name +
            " 的切换时间须在 0–" +
            (n.data.durationSec ?? 15) +
            " 秒内，结束须晚于开始",
        );
      rows.push(
        name +
          "起始为" +
          desc(a) +
          "，在第" +
          c.start +
          "–" +
          c.end +
          "秒通过" +
          c.method +
          "切换至" +
          desc(b) +
          "，此后保持结束形态。两图为同一人，保持身份、音色和动作连续，不同时出现两个分身",
      );
    }
  }
  return { errors, rows, active };
}

// Omitted = suggest, source id = keep this reference, null = create an empty look.
// Every other id must belong to the selected destination, even after library edits.
export type RecastChoices = Record<string, string | null>;

export function planRecast(
  src: CanvasDocument,
  d: Custom,
  old: string,
  target: string,
  choices: RecastChoices = {},
  unreadable?: (a: AssetRef) => boolean,
) {
  const items = catalog(src, d);
  const group = family(items, old);
  const options = family(items, target);
  const before = group.find(i => i.id === old && i.kind === "角色");
  const after = options.find(i => i.id === target && i.kind === "角色");
  if (!before || !after || old === target) throw Error("请选择两个不同的有效角色");

  const shots = src.nodes.filter(n => n.type === "video").map(n => ({
    n, ids: bindings(src, d, n.id),
  }));
  const errors: string[] = [];
  const rows = group.flatMap(source => {
    const uses = shots.filter(s => s.ids.includes(source.id));
    if (!uses.length) return [];
    const matches = source.id === old ? [after] : options.filter(
      i => i.kind === "造型" && !!i.name.trim() && i.name.trim() === source.name.trim(),
    );
    const choice = Object.hasOwn(choices, source.id) ? choices[source.id]
      : matches.length > 1 ? undefined : matches[0]?.id ?? null;
    const keep = choice === source.id;
    const destination = keep ? source : options.find(i => i.id === choice);
    if (choice === undefined) errors.push(source.name + " 有多个同名造型，请手动选择");
    else if (choice !== null && !destination) errors.push(source.name + " 的目标形态已失效，请重新选择");
    const missing = choice === null || (!!destination && !usableImage(selectedArt(destination, d.images), unreadable));
    return [{ source, choice, destination, keep, missing, uses: uses.length }];
  });
  const bySource = new Map(rows.map(row => [row.source.id, row]));
  const changed = shots.filter(({ ids }) => ids.some(id => {
    const row = bySource.get(id);
    return row && !row.keep;
  }));
  for (const { n, ids } of changed) {
    const active = cues(n, d);
    const cue = active[old];
    if (active[target] || options.some(i => ids.includes(i.id))) {
      errors.push(n.data.label + " 已有目标角色，请先处理重复出镜");
    }
    // Never collapse two slots and silently renumber the remaining @图片 references.
    const selected = ids.map(id => bySource.get(id)?.choice ?? id);
    if (new Set(selected).size < new Set(ids).size) {
      errors.push(n.data.label + " 中多个形态指向同一张图，请分别选择");
    }
    if (cue) {
      if (![cue.from, cue.to].every(id => ids.includes(id) && bySource.has(id))) {
        errors.push(n.data.label + " 形态引用已变化，请先检查出镜编排");
      } else if (bySource.get(cue.from)?.keep !== bySource.get(cue.to)?.keep) {
        errors.push(n.data.label + " 的变身前后须属于同一角色，请同时保留或同时改配");
      }
    }
  }
  return { before, options, rows, changed, errors, items };
}

export function recast(
  src: CanvasDocument,
  d: Custom,
  old: string,
  target: string,
  choices: RecastChoices = {},
  unreadable?: (a: AssetRef) => boolean,
) {
  const { before, rows, changed, errors, items } = planRecast(src, d, old, target, choices, unreadable);
  if (errors.length) throw Error(errors.join("；"));
  const refs = { ...d.refs };
  const forms = { ...d.forms };
  const edits = { ...d.items };
  const renames = { ...d.renames };
  const map = new Map<string, string>();
  const missingItems = new Map<string, Item>();
  for (const { source, destination, keep, missing } of rows) {
    const item: Item = destination ?? {
      id: crypto.randomUUID(), owner: target, kind: "造型", name: source.name,
    };
    if (!destination) edits[item.id] = item;
    if (missing) missingItems.set(item.id, item);
    if (!keep) map.set(source.id, item.id);
  }
  for (const { n, ids } of changed) {
    refs[n.id] = ids.map(id => map.get(id) ?? id);
    const active = { ...cues(n, d) };
    const c = active[old];
    if (c && map.has(c.from)) {
      delete active[old];
      active[target] = { ...c, from: map.get(c.from)!, to: map.get(c.to)! };
      forms[n.id] = active;
    }
    const names = { ...renames[n.id] };
    for (const key of Object.keys(names)) {
      if (names[key] === old) names[key] = target;
      else if (map.has(names[key]) && map.get(names[key]) !== target) names[key] = map.get(names[key])!;
    }
    // A look name shared with another subject in this shot is ambiguous.
    // Change only unambiguous labels, without rewriting the generated cue.
    for (const { source, destination } of rows) {
      if (source.kind !== "造型" || destination?.kind !== "造型" ||
          !ids.includes(source.id) || source.name === destination.name) continue;
      if (!items.some(i => i.id !== source.id && ids.includes(i.id) && i.name === source.name)) {
        names[source.name] = destination.id;
      }
    }
    names[roleName(before.name)] = target;
    if (d.roles[old]) names[d.roles[old]] = target;
    renames[n.id] = names;
  }
  return {
    patch: { refs, forms, items: edits, renames },
    count: changed.length,
    missing: [...missingItems.values()].map(i => i.name),
    missingIds: [...missingItems.keys()],
  };
}
