import type { AssetRef, CanvasDocument, StoryEntity } from './types.ts';

export type MediaInputKind = 'image' | 'video' | 'audio';

export type MediaInputInvalidReason =
  | 'cross_project'
  | 'missing'
  | 'empty'
  | 'corrupt'
  | 'wrong_kind'
  | 'unreadable';

export interface MediaInputDiagnostic {
  relativePath: string;
  kind: MediaInputKind;
  name?: string;
  reason: MediaInputInvalidReason;
  sizeBytes?: number;
  detail?: string;
}

export type MediaHealthMap = Readonly<Record<string, MediaInputDiagnostic>>;

export interface ConsumedMediaRef {
  sourceProjectId?: string;
  kind: MediaInputKind;
  relativePath: string;
  label: string;
}

export function isLocalRelativeMediaPath(relativePath?: string): boolean {
  const trimmed = relativePath?.trim() ?? '';
  if (!trimmed) return false;
  if (/^(?:https?:|data:|blob:)/i.test(trimmed)) return false;
  if (trimmed.startsWith('__planned_')) return false;
  return true;
}

export function mediaHealthKey(kind: MediaInputKind, relativePath: string): string {
  return `${kind}:${relativePath.trim().replaceAll('\\', '/').replace(/^\/+/, '')}`;
}

export function mediaBaseName(relativePath: string): string {
  const normalized = relativePath.trim().replaceAll('\\', '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function collectCanvasMediaRefs(
  canvas: CanvasDocument | undefined,
  entities?: readonly StoryEntity[],
): ConsumedMediaRef[] {
  if (!canvas) return [];
  const refs: ConsumedMediaRef[] = [];
  const seen = new Set<string>();
  const push = (kind: AssetRef['kind'] | MediaInputKind, relativePath: string | undefined, label?: string) => {
    if (kind !== 'image' && kind !== 'video' && kind !== 'audio') return;
    if (!relativePath || !isLocalRelativeMediaPath(relativePath)) return;
    const dedupeKey = mediaHealthKey(kind, relativePath);
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    refs.push({
      kind,
      relativePath: relativePath.trim(),
      label: label?.trim() || mediaBaseName(relativePath),
    });
  };

  for (const node of canvas.nodes) {
    if (!node?.data) continue;
    for (const ref of node.data.outputAssets ?? []) {
      push(ref.kind, ref.relativePath, ref.name);
    }
    for (const ref of node.data.inputAssets ?? []) {
      push(ref.kind, ref.relativePath, ref.name);
    }
    for (const cam of node.data.stage3d?.cameras ?? []) {
      if (cam.lastCapturePath) {
        push('image', cam.lastCapturePath, cam.label);
      }
    }
  }

  if (canvas.consistencyLock?.locked) {
    const entitiesById = new Map((entities ?? []).map((e) => [e.id, e]));
    for (const charId of canvas.consistencyLock.characterIds ?? []) {
      const entity = entitiesById.get(charId);
      if (entity?.refAssetPath) {
        push('image', entity.refAssetPath, entity.name);
      }
    }
  }

  return refs;
}
