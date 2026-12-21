import { customize, type Custom } from "./master-custom.ts";
import { libModels, libVideoFormat } from "./studio-channel.ts";
import { formPlan } from "./studio-forms.ts";
import { bindings, catalog } from "./studio-library.ts";
import { inspectShot } from "./studio-preflight.ts";
import { recoverStyleVersions, signature, slot, type Version } from "./studio-production.ts";
import { activeVersion, lockedVersion, reconcileVersion } from "./studio-queue.ts";
import type { AssetRef, CanvasDocument, WorkflowJob } from "./types.ts";

export type Customer = { name: string; intro: string; id?: string };
export type ImageCheck = { files: string; invalid: number };
export type FinalCut = { inputs: string; asset: AssetRef };

export function mergeCustomers(existing: Customer[], raw: string): Customer[] {
  const rows = existing.slice();
  const index = new Map(rows.map((c, j) => [c.name.trim(), j]));
  for (const line of raw.split(/\r?\n/)) {
    const [name, ...rest] = line.split(/[\t｜|]/).map(v => v.trim());
    if (!name) continue;
    const intro = rest.join(" ");
    const j = index.get(name);
    if (j === undefined) {
      index.set(name, rows.length);
      rows.push({ name, intro });
    } else if (!rows[j].id) rows[j] = { name, intro };
    else if (!rows[j].intro) rows[j] = { ...rows[j], intro };
  }
  return rows;
}

export function imageSet(assets: AssetRef[]) {
  return JSON.stringify([...new Set(assets.map(a => JSON.stringify([a.sourceProjectId, a.id, a.relativePath])))].sort());
}

export function orderedShots(src: CanvasDocument) {
  return src.nodes.filter(n => n.type === "video")
    .sort((a, b) => a.data.label.localeCompare(b.data.label, "zh", { numeric: true }));
}

// Recompute from the customer canvas and its current draft. A parent tab may
// have been closed for the entire generation and review cycle.
export function customerProgress({
  project, src, draft: d, docs, jobs, history, check, final, pending,
}: {
  project: string; src: CanvasDocument; draft: Custom;
  docs: CanvasDocument[]; jobs: WorkflowJob[]; history: Version[];
  check?: ImageCheck; final?: FinalCut; pending?: boolean;
}) {
  const plan = customize(src, d);
  const items = catalog(src, d);
  const originalItems = catalog(src, {});
  const art = (id: string) => {
    const i = items.find(item => item.id === id);
    return i?.art ?? (i?.original && d.images[i.original.id]) ?? i?.original;
  };
  const needs = items.filter(i => !art(i.id)?.relativePath ||
    (i.kind === "造型" && !items.some(r => r.kind === "角色" && r.id === i.owner)) ||
    ((i.photo || d.photos[i.id]) && !i.art && !(i.original && d.images[i.original.id])) ||
    (i.kind === "分镜图" && !i.art && i.parts?.some(id => !art(id) ||
      art(id)?.id !== items.find(p => p.id === id)?.original?.id)));
  const shots = orderedShots(src);
  const byId = new Map(docs.map(doc => [doc.id, doc]));
  const all = recoverStyleVersions(src.id, docs, history);
  const versions = all.flatMap(v => {
    if (v.action !== "video" && v.action !== "style") return [];
    const doc = byId.get(v.canvas);
    const node = doc?.nodes.find(n => n.id === v.node);
    if (v.channel === "test" || (node ? node.data.providerId !== "libtv" : v.channel !== "libtv")) return [];
    return [doc ? reconcileVersion(v, doc, jobs) : v];
  });
  const unique = new Map<string, Version>();
  const errors: string[] = [];
  const warnings: string[] = [];
  const images: AssetRef[] = [];
  const clips: AssetRef[] = [];
  const signatures = new Map<string, string>();
  let approved = 0;
  let reused = 0;
  if (!shots.length) errors.push("没有视频镜头");
  if (pending) errors.push("请先确认或放弃 AI 候选");
  if (needs.length) errors.push("待补图或指定角色 · " + needs.map(i => i.name).join("、"));
  for (const n of shots) {
    const next = plan.draft.nodes.find(x => x.id === n.id)!;
    const form = formPlan(next, d, items, bindings(src, d, n.id));
    const report = inspectShot({
      src, draft: plan.draft, shot: n, custom: d, items, originalItems,
      errors: [...form.errors, ...(plan.editErrors[n.id] ? [plan.editErrors[n.id]] : [])],
      model: libModels.find(m => m.modality === "video"),
    });
    const inputs = report.after.refs.flatMap(r => r.asset?.relativePath ? [r.asset] : []);
    images.push(...inputs);
    const sig = signature({ action: "video", ids: [n.id], label: n.data.label,
      prompt: report.after.prompt, inputs, duration: report.after.duration, ...libVideoFormat(next.data.aspectRatio) });
    signatures.set(n.id, sig);
    const take = d.videos?.[n.id];
    const accepted = take?.signature === sig && take.asset?.kind === "video" &&
      !all.some(v => v.channel === "test" && v.asset?.id === take.asset.id);
    const rejected = versions.find(v => v.action === "video" && v.ids[0] === n.id && v.signature === sig)?.state === "已退回";
    const original = next.data.outputAssets?.find(a => a.kind === "video");
    const reuse = !accepted && !plan.affected.has(n.id) && !next.data.stale && !rejected && !take && original;
    if (!reuse) errors.push(...report.errors.map(e => n.data.label + " · " + e));
    warnings.push(...report.warnings);
    if (accepted) { clips.push(take.asset); approved++; }
    else if (reuse) { clips.push(reuse); reused++; }
  }
  for (const v of versions) {
    const id = v.ids[0];
    if (v.action === "video" ? !signatures.has(id) : !items.some(i => i.id === id)) continue;
    if (!lockedVersion(v) && v.action === "video" && v.signature !== signatures.get(id)) continue;
    if (!unique.has(slot(v)) || lockedVersion(v)) unique.set(slot(v), v);
  }
  const latest = [...unique.values()];
  const active = latest.some(activeVersion);
  const locked = latest.some(lockedVersion);
  const waiting = latest.filter(v => v.state === "待审核").length;
  const problem = latest.find(v => ["待核对", "失败", "已退回", "已暂停"].includes(v.state));
  const status = latest.find(activeVersion)?.state ?? problem?.state ?? (waiting ? "待审核" : latest.length ? "已完成" : "未提交");
  const files = imageSet(images);
  const checked = check?.files === files;
  if (checked && check.invalid) errors.push(check.invalid + " 份图片文件异常");
  if (clips.some(a => a.sourceProjectId && a.sourceProjectId !== project)) errors.push("合成前请将跨项目视频导入本项目");
  const ratio = libVideoFormat(shots[0]?.data.aspectRatio).ratio;
  const inputs = JSON.stringify([d.company, ratio, clips.map(a => [a.id, a.relativePath])]);
  const ready = !errors.length && !locked && !waiting && clips.length === shots.length;
  const output = ready && final?.inputs === inputs ? final.asset : undefined;
  return {
    company: d.company, intro: d.intro, images, files, checked, warnings, errors,
    imageCount: items.length, complete: items.length - needs.length,
    generated: latest.filter(v => v.asset).length, submitted: latest.length, status, active, waiting,
    approved, reused, total: shots.length, clips, ready, inputs, ratio, output,
  };
}
