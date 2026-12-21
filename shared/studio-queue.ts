import { modality, slot, type Version } from "./studio-production.ts";
import type { CanvasDocument, WorkflowJob } from "./types.ts";

export const activeVersion = (v: Version) =>
  ["提交中", "核对中", "排队中", "生成中", "正在收尾"].includes(v.state);

export function lockedVersion(v: Version) {
  return activeVersion(v) || v.state === "待核对";
}

export function reconcileVersion(v: Version, doc: CanvasDocument, jobs: WorkflowJob[], now = Date.now()): Version {
  if (!lockedVersion(v) && v.state !== "失败" && v.state !== "已暂停") return v;
  const n = doc.nodes.find(x => x.id === v.node)?.data;
  const job = jobs.find(j => j.kind === "workflow" && j.canvasId === v.canvas && (!v.jobId || j.id === v.jobId));
  const child = jobs.find(j => j.canvasId === v.canvas && j.nodeId === v.node);
  const next = { ...v, jobId: job?.id ?? v.jobId, progress: child?.progress ?? job?.progress };
  if (n?.status === "completed" && (modality(v.action) === "text" ? n.outputText : n.outputAssets?.[0]?.kind === modality(v.action))) {
    return { ...next, state: "待审核", asset: n.outputAssets?.[0], text: n.outputText, cost: n.lastCostUsd, error: undefined };
  }
  if (!lockedVersion(v)) return v;
  const expired = !job && now - v.time > 90000;
  const cancelled = job?.status === "cancelled";
  if (n?.studioUncertain || job?.status === "waiting" ||
      (n?.studioSubmitted && n.status !== "error" && (job?.status === "error" || job?.status === "completed"))) {
    return { ...next, state: "待核对", error: n?.errorMessage || "服务商可能已接单，请核对后再操作" };
  }
  if (cancelled || expired) {
    // Cancellation stops dispatch. LibTV may still return the already paid shot.
    if (n?.studioSubmitted && n.status !== "error" && cancelled) {
      return { ...next, state: "正在收尾", error: "已暂停后续任务，正在取回本项结果" };
    }
    if (child?.videoDispatch || child?.videoTask || (expired && n?.studioSubmitted && n.status !== "error")) {
      return { ...next, state: "待核对", error: "可能已提交服务商，请核对结果，勿重复生成" };
    }
    if (n && !n.studioSubmitted && (cancelled || (n.providerId === "libtv" && n.status !== "error"))) {
      return { ...next, state: "已暂停", error: undefined };
    }
  }
  if (n?.status === "error" || job?.status === "error" || job?.status === "completed") {
    return { ...next, state: "失败", error: n?.errorMessage || job?.message || "未返回可用结果" };
  }
  if (!n || expired) return { ...next, state: "待核对", error: "提交状态未知，请核对任务队列，勿重复提交" };
  if (v.state === "待核对") return v;
  if (n.status === "running" || n.studioSubmitted || child?.status === "running") return { ...next, state: "生成中" };
  if (job || n.status === "queued" || n.status === "waiting") return { ...next, state: "排队中" };
  return next;
}

export function reviewVersion(history: Version[], target: Version, accept: boolean) {
  return history.map(v => {
    if (v.channel !== target.channel || slot(v) !== slot(target) || !v.asset) return v;
    if (v.node === target.node) return { ...v, state: accept ? "已采用" : "已退回" };
    return accept && v.state !== "已退回" ? { ...v, state: "历史版" } : v;
  });
}

// History is newest first. A restarted slot supersedes earlier checkpoints even
// when the restarted job is already complete or still needs reconciliation.
export function checkpoints(history: Version[]) {
  const seen = new Set<string>();
  return history.filter(v => {
    const key = slot(v);
    if (seen.has(key)) return false;
    seen.add(key);
    return (v.action === "style" || v.action === "video") &&
      (v.state === "已暂停" || v.state === "失败" || v.state === "已退回") &&
      !history.some(x => slot(x) === key && lockedVersion(x));
  });
}

export function videoState(history: Version[], id: string, signature?: string) {
  const list = history.filter(v => v.action === "video" && v.ids[0] === id);
  const active = list.find(lockedVersion);
  if (active) return active.state;
  const latest = list.find(v => v.signature === signature && v.state !== "历史版");
  return latest?.state;
}
