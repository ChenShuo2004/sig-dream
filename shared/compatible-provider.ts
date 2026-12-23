import type { ModelModality, ProviderConfig } from './types.ts';

export const KEY_REQUIRED_PRESETS = new Set([
  'manxiaobai',
  'onioncreate',
  'openrouter',
  'openai',
  'gemini',
  'deepseek',
  'new-api',
  'volcengine-ark',
]);

const seedanceId = /^(?:doubao-)?seedance(?:[-.]|$)/i;
const relayVideoId =
  /(?:^|[\/_-])(?:(?:doubao-)?seedance|sora|veo|kling|wan|happywan|hailuo|minimax[-_]?h3|h3[-_]|magi[-_]?2|vidu|jimeng|pixverse|luma|runway)(?:[-._\/0-9]|$)/i;

export function isOpenPixVideoRelay(providerId: string, baseUrl: string): boolean {
  if (/^manxiaobai$/i.test(providerId.trim())) return true;
  const endpoint = URL.parse(baseUrl.trim());
  return Boolean(endpoint && /(?:^|\.)(?:manxiaobai\.(?:online|top|com|cn)|openpix\.cc)$/i.test(endpoint.hostname));
}

export function isOnionCreateVideoRelay(providerId: string, baseUrl: string): boolean {
  if (/^onioncreate$/i.test(providerId.trim())) return true;
  const endpoint = URL.parse(baseUrl.trim());
  return Boolean(endpoint && /(?:^|\.)onioncreate\.(?:xyz|com|ai|cn)$/i.test(endpoint.hostname));
}

export function isSeedanceModel(model: string): boolean {
  return model.trim().replace(/^opendesign:/i, '').split('/').some((part) => seedanceId.test(part));
}

export function isArkProvider(providerId: string, baseUrl: string): boolean {
  const endpoint = URL.parse(baseUrl);
  return (
    /^(?:volcengine-)?ark(?:-|$)/i.test(providerId) ||
    Boolean(endpoint && /^ark\.[\w-]+\.volces\.com$/i.test(endpoint.hostname))
  );
}

export function requiresCompatibleKey(id: string, baseUrl = ''): boolean {
  return KEY_REQUIRED_PRESETS.has(id) || isArkProvider(id, baseUrl);
}

export function isArkMediaModel(type: string, model: string): boolean {
  return (
    (type === 'video' && /^doubao-seedance-/i.test(model)) ||
    (type === 'image' && /^doubao-seedream-/i.test(model))
  );
}

export function missingArkKey(
  providers: readonly ProviderConfig[],
  type: string,
  model: string,
  providerId?: string,
): boolean {
  const pinned = providers.find((provider) => provider.id === providerId);
  if (providerId && !isArkProvider(providerId, pinned?.baseUrl ?? '')) return false;
  if (!isArkMediaModel(type, model) && !(providerId && (type === 'image' || type === 'video'))) return false;
  return !providers.some(
    (provider) =>
      provider.kind === 'openai-compatible' &&
      provider.enabled &&
      (!providerId || provider.id === providerId) &&
      provider.baseUrl?.trim() &&
      isArkProvider(provider.id, provider.baseUrl) &&
      (provider.hasApiKey || provider.apiKey?.trim()),
  );
}

export function isArkVideoModel(providerId: string, baseUrl: string, model: string): boolean {
  return seedanceId.test(model) && isArkProvider(providerId, baseUrl);
}

export function isCompatibleVideoModel(
  providerId: string,
  baseUrl: string,
  model: string,
  endpointTypes?: readonly string[],
): boolean {
  if (isArkVideoModel(providerId, baseUrl, model)) return true;
  if (isArkProvider(providerId, baseUrl)) return false;
  if (endpointTypes?.some((t) => t.toLowerCase() === 'openai-video')) return true;
  return relayVideoId.test(model.trim());
}

// Never send an explicit account or explicitly pinned provider+model request to a different endpoint.
export function compatibleMediaFallback(
  providers: readonly ProviderConfig[],
  modality: ModelModality,
  model?: string,
  providerId?: string,
): ProviderConfig | undefined {
  if (modality !== 'image' && modality !== 'audio' && modality !== 'video') return;
  if (model?.startsWith('opendesign:')) return;
  if (providerId && (providerId !== 'atlascloud' || Boolean(model?.trim()))) return;
  return providers.find((p) => {
    if (p.kind !== 'openai-compatible' || !p.enabled || !p.baseUrl?.trim()) return false;
    if (requiresCompatibleKey(p.id, p.baseUrl) && !p.hasApiKey && !p.apiKey?.trim()) return false;
    if (modality === 'audio' && isArkProvider(p.id, p.baseUrl)) return false;
    if (modality === 'video') {
      return Boolean(p.defaultVideoModel?.trim() || p.id === 'manxiaobai');
    }
    return Boolean((modality === 'image' ? p.defaultImageModel : p.defaultAudioModel)?.trim());
  });
}
