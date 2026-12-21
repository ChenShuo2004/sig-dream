export const STUDIO_LAYOUT_KEY = "studio.layout";
export const STUDIO_DEFAULTS_KEY = "studio.defaults";
export const STUDIO_LIBTV_RATES_KEY = "studio.libtv.rates";

export function draftStorageKey(project: string, canvasId: string): string {
  return `studio.draft.${project}.${canvasId}`;
}

export function taskStorageKey(project: string, canvasId: string): string {
  return `studio.task.${project}.${canvasId}`;
}

export function clipAnalysisKey(draftKey: string, assetId?: string): string {
  return `${draftKey}.analysis.${assetId ?? ""}`;
}

export function readStudioJson<T>(key: string): T | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    // fail-open: corrupted or unavailable browser storage falls back to a fresh draft
    return undefined;
  }
}

export function readStudioJsonOr<T>(key: string, fallback: T): T {
  return readStudioJson<T>(key) ?? fallback;
}

export function writeStudioJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // fail-open: quota or private-mode failures are reported to the caller via boolean return
    return false;
  }
}

export function readStudioString(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // fail-open: unavailable storage falls back to default layout/analysis state
    return null;
  }
}

export function writeStudioString(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // fail-open: quota or private-mode failures are reported to the caller via boolean return
    return false;
  }
}

export function removeStudioKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // fail-open: best-effort cleanup when storage is unavailable
  }
}

import { initialCustom, type Custom } from "../../../../../shared/master-custom.ts";
import type { CanvasDocument } from "../../../../../shared/types.ts";

export function restoreDraft(key: string, src: CanvasDocument) {
  const stored = readStudioJson<Partial<Custom>>(key);
  const draft = initialCustom(src);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return draft;
  stored.textRules = Array.isArray(stored.textRules)
    ? stored.textRules.filter(r => typeof r?.from === "string" && typeof r.to === "string")
    : [];
  for (const field of ["name", "brief", "company", "original", "intro"] as const) {
    if (typeof stored[field] !== "string") delete stored[field];
  }
  for (const field of ["scripts", "roles", "images", "photos", "refs", "items", "forms", "videos", "shotEdits", "renames"] as const) {
    if (!stored[field] || typeof stored[field] !== "object" || Array.isArray(stored[field])) delete stored[field];
  }
  return { ...draft, ...stored };
}
