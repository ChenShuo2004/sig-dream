import { libVideoFormat, libVideoProblem, studioModels, type StudioChannel } from "./studio-channel.ts";
import { referenceProblems } from "./studio-preflight.ts";
import type { Kind } from "./studio-library.ts";
import type { AssetRef, CanvasNode, ModelDescriptor } from "./types.ts";
export type JobType = "style" | "detect" | "cast" | "script" | "video";
export type RequestSpec = {
  action: JobType;
  studioKind?: Kind;
  ids: string[];
  options?: string[];
  fullCast?: boolean;
  label: string;
  prompt: string;
  inputs: AssetRef[];
  duration?: number;
  ratio?: CanvasNode["data"]["aspectRatio"];
  resolution?: string;
};
export type Version = Pick<
  RequestSpec,
  "action" | "ids" | "options" | "label" | "fullCast"
> & {
  canvas: string;
  node: string;
  jobId?: string;
  channel?: StudioChannel;
  credits?: number;
  model: string;
  time: number;
  progress?: number;
  state: string;
  asset?: AssetRef;
  text?: string;
  error?: string;
  cost?: number;
  estimate: number;
  signature?: string;
};
export function slot(s: Pick<RequestSpec, "action" | "ids">) {
  return s.action + ":" + (s.ids[0] ?? "");
}
export function modality(a: JobType) {
  return a === "style" ? "image" : a === "video" ? "video" : "text";
}
export function signature(s: RequestSpec) {
  return JSON.stringify([
    s.prompt,
    s.inputs.map((a) => a.sourceProjectId ? [a.id, a.relativePath, a.sourceProjectId] : [a.id, a.relativePath]),
    s.duration,
    s.ratio,
    s.resolution,
  ]);
}
export function modelId(m: ModelDescriptor) {
  return JSON.stringify([m.providerId, m.id]);
}
export function productionNode(
  s: RequestSpec,
  m: ModelDescriptor,
  id: string,
  index: number,
): CanvasNode {
  const type = modality(s.action);
  if (m.modality !== type || m.available === false)
    throw Error("请重新选择可用模型");
  if (m.providerId === "libtv") {
    if (type === "text" || m.id !== studioModels[type] || !s.inputs.length || s.inputs.some(a => a.kind !== "image"))
      throw Error("请核对 LibTV 模型与参考图");
    if (type === "video") {
      s = { ...s, ...libVideoFormat(s.ratio) };
      const problem = libVideoProblem(s.duration ?? 0, s.ratio, s.prompt);
      if (problem) throw Error(problem);
    }
  }
  if (!s.prompt.trim()) throw Error(s.label + " 缺少提示词");
  if (s.action === "detect" && s.inputs.length !== 1)
    throw Error("识别需要一张有效分镜图");
  if (type === "video") {
    const issue = referenceProblems(s.prompt, s.inputs.length, m)[0];
    if (issue) throw Error(s.label + " · " + issue);
    if (!Number.isInteger(s.duration) || !s.duration || s.duration < 1)
      throw Error(s.label + " 请指定整数秒数");
  }
  return {
    id,
    type,
    position: { x: (index % 4) * 550, y: Math.floor(index / 4) * 650 },
    data: {
      nodeType: type,
      status: "idle",
      label: s.label,
      ...(s.action === "style" && s.studioKind
        ? { studioItem: { kind: s.studioKind, kindSource: "entry" } }
        : {}),
      model: m.id,
      providerId: m.providerId,
      ...(type !== "text" ? { studioChannel: m.providerId === "libtv" ? "libtv" : "test" } : {}),
      prompt: s.prompt,
      inputAssets: s.inputs,
      mode:
        type === "video"
          ? "reference-to-video"
          : type === "image"
            ? "image-to-image"
            : "llm",
      ...(s.action === "detect" ? { studioReadFrame: true } : {}),
      ...(type !== "text" ? { aspectRatio: s.ratio ?? "16:9" } : {}),
      ...(type === "video"
        ? {
            durationSec: s.duration,
            resolution: s.resolution ?? "1080p",
            generateAudio: true,
          }
        : {}),
    },
  };
}

export function recoverStyleVersions(source: string, docs: import("./types.ts").CanvasDocument[], history: Version[]) {
  const found: Version[] = [];
  const existing = new Map(history.map(v => [JSON.stringify([v.canvas, v.node]), v]));
  const migrated = new Map<Version, Version>();
  for (const doc of docs) {
    for (const {id, data} of doc.nodes) {
      const asset = data.outputAssets?.[0];
      const video = typeof data.studioVideoTarget === "string";
      const target = video ? data.studioVideoTarget : data.studioStyleTarget;
      if (data.studioSource !== source || typeof target !== "string") continue;
      const channel = data.providerId === "libtv" ? "libtv" : "test";
      const prior = existing.get(JSON.stringify([doc.id, id]));
      if (prior) {
        if (!prior.channel) migrated.set(prior, { ...prior, channel });
        continue;
      }
      const complete = data.status === "completed" && asset?.kind === (video ? "video" : "image");
      // A paid dispatch survives lost browser storage. Lock its slot until
      // the original receipt can be resolved. Never revive idle draft nodes.
      if (!complete && !(channel === "libtv" && data.studioSubmitted)) continue;
      found.push({
        action: video ? "video" : "style", ids: [target], label: data.label || (video ? "视频" : "同风格生成"),
        channel,
        signature: typeof data.studioSignature === "string" ? data.studioSignature : undefined,
        canvas: doc.id, node: id, model: data.model === "doubao-seedream-5-5" ? "Seedream 5.5" : data.model || "",
        state: complete ? "待审核" : data.studioUncertain ? "待核对" : data.status === "error" ? "失败" : "生成中",
        time: Date.parse(asset?.createdAt || doc.updatedAt) || 0, asset: complete ? asset : undefined, estimate: 0,
        error: data.errorMessage,
      });
    }
  }
  const restored = migrated.size ? history.map(v => migrated.get(v) ?? v) : history;
  return found.length ? [...found, ...restored].sort((a,b) => b.time - a.time) : restored;
}
