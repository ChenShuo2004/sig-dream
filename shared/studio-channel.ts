import type { AspectRatio, CanvasNode, ModelDescriptor } from "./types.ts";

export type StudioChannel = "libtv" | "test";
export const studioModels = { image: "doubao-seedream-5-5", video: "magi-2" } as const;
export const libModels: ModelDescriptor[] = (["image", "video"] as const).map(modality => ({
  providerKind: "local-agent",
  providerId: "libtv",
  modality,
  id: studioModels[modality],
  name: modality === "image" ? "Seedream 5.5" : "MAGI-2",
  displayName: modality === "image" ? "Seedream 5.5" : "MAGI-2",
  categories: [],
  costTier: "standard",
  supportedModes: [modality === "image" ? "image-to-image" : "reference-to-video"],
}));

// The formal channel has its own catalog. Neither a saved override nor a
// provider with the same model name may change the billing destination.
export function studioChoices(models: ModelDescriptor[], kind: "image" | "video" | "text", channel: StudioChannel) {
  if (kind !== "text" && channel === "libtv") return libModels.filter(m => m.modality === kind);
  return models.filter(m => m.providerId !== "libtv" && m.modality === kind && m.available !== false &&
    (kind === "text" || !m.supportedModes?.length ||
     m.supportedModes.includes(kind === "video" ? "reference-to-video" : "image-to-image")));
}

export function libVideoFormat(ratio?: AspectRatio) {
  return { ratio: !ratio || ratio === "auto" ? "16:9" as const : ratio, resolution: "1080p" };
}

export function libVideoProblem(duration: number, ratio?: string, prompt = "") {
  if (!Number.isInteger(duration) || duration < 4 || duration > 30) return "MAGI-2 时长须为 4–30 秒";
  if (ratio && !["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"].includes(ratio)) return "MAGI-2 不支持画幅 " + ratio;
  if (prompt.length > 15000) return "MAGI-2 提示词最多 15000 字符";
}

// Do not let the general canvas executor remap a production task to a
// configured provider, even when a user opens a task canvas directly.
export function guardStudioRoute(node?: CanvasNode) {
  if (!node || !["image", "video"].includes(node.type)) return;
  const d = node.data;
  if (d.providerId === "libtv" || d.studioChannel === "libtv" ||
      (d.studioSource && (d.studioStyleTarget || d.studioVideoTarget) && d.studioChannel !== "test")) {
    throw Error("请从母版工坊核对 LibTV 账号与积分。sig-dream 仅在工坊测试模式下可用。");
  }
}
