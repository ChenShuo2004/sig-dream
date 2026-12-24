import { createHash, randomUUID } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { appendTextPath } from './text-url.ts';
import { resolveMediaBinaries, validateMp4Buffer } from '../media/ffmpeg.ts';
import { validateProviderMediaInput } from '../media/validate-media.ts';
import { readErrorBody } from './error-body.ts';
import {
  isArkProvider,
  isArkVideoModel,
  isCompatibleVideoModel,
  isOnionCreateVideoRelay,
  isOpenPixVideoRelay,
} from '../../shared/compatible-provider.ts';
import { arkImageFeatures, compatibleImageSpec } from '../../shared/ark-image.ts';
import type { ModelDescriptor, ProviderTestResult } from '../../shared/types.ts';
import { buildProviderConnectionFailure } from '../../shared/provider-errors.ts';
import { normalizeVideoMode } from '../../shared/node-validation.ts';
import type { AtlasTextResponse, ChatMessage, ChatToolCall, ChatToolDefinition } from './atlascloud.ts';
import { downloadMediaOutput, toAtlasMediaInput } from './atlascloud.ts';
import type { ImageGenerationRequest, VideoGenerationRequest } from './store.ts';

function cleanBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('OpenAI-compatible baseUrl is required');
  return trimmed;
}

function compatHeaders(apiKey?: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'OpenTV/1.0',
    ...extra,
  };
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function requestCompatibleApi(
  opts: { baseUrl: string; apiKey?: string; signal?: AbortSignal },
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<Response> {
  const timeout = AbortSignal.timeout(endpoint === '/models' ? 20_000 : 60_000);
  return fetch(`${cleanBaseUrl(opts.baseUrl)}${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers: compatHeaders(opts.apiKey, body ? { 'Content-Type': 'application/json' } : { Accept: 'application/json' }),
    body: body ? JSON.stringify(body) : undefined,
    redirect: endpoint === '/models' ? 'follow' : 'error',
    signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
  });
}

export async function testCompatibleConnection(opts: {
  baseUrl: string;
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<ProviderTestResult> {
  const startedAt = Date.now();
  try {
    const res = await requestCompatibleApi(opts, '/models');
    if (!res.ok) {
      return {
        ok: false,
        message: `Endpoint returned HTTP ${res.status}`,
        latencyMs: Date.now() - startedAt,
      };
    }
    const json = (await res.json().catch(() => null)) as { data?: unknown[] } | null;
    const count = Array.isArray(json?.data) ? json.data.length : undefined;
    return {
      ok: true,
      message: count !== undefined ? `Connected (${count} models listed)` : 'Connected to OpenAI-compatible endpoint',
      ...(count !== undefined ? { modelCount: count } : {}),
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return buildProviderConnectionFailure(error, {
      providerKind: 'openai-compatible',
      baseUrl: opts.baseUrl,
      apiKey: opts.apiKey,
      latencyMs: Date.now() - startedAt,
    });
  }
}

const COMPATIBLE_MODELS_TTL_MS = 60_000;
const compatibleModelsCache = new Map<string, { fetchedAt: number; models: ModelDescriptor[] }>();
const compatibleModelsInFlight = new Map<string, Promise<ModelDescriptor[]>>();

export function clearCompatibleModelsCache(providerId?: string): void {
  if (!providerId) {
    compatibleModelsCache.clear();
    return;
  }
  for (const key of compatibleModelsCache.keys()) {
    if (key.startsWith(`${providerId}:`)) compatibleModelsCache.delete(key);
  }
}

function arkVideoModes(model: string): string[] {
  if (/-t2v-/i.test(model)) return ['text-to-video'];
  const modes = ['image-to-video'];
  if (!/-i2v-/i.test(model)) modes.push('text-to-video');
  if (!/-1-0-pro/i.test(model)) modes.push('first-last-frame');
  if (!/-1-[05]-/.test(model) || /-1-0-lite-i2v-/i.test(model)) modes.push('reference-to-video');
  return modes;
}

function arkVideoFeatures(model: string, custom?: ModelDescriptor) {
  const modes = custom?.supportedModes?.length ? custom.supportedModes : arkVideoModes(model);
  return {
    supportedModes: modes,
    supportsFirstLastFrame: custom?.supportsFirstLastFrame ?? modes.includes('first-last-frame'),
    supportsReferenceImages: custom?.supportsReferenceImages ?? modes.includes('reference-to-video'),
    supportsAudioOutput: custom?.supportsAudioOutput ?? !model.includes('-1-0-'),
    capabilities: {
      aspectRatios: ['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4'],
      ...(/-(flash|fast|mini)-/i.test(model) && { resolutions: ['480p', '720p'] }),
      ...custom?.capabilities,
    },
  };
}

function relayVideoFeatures(model: string, custom?: ModelDescriptor) {
  const modes = custom?.supportedModes?.length
    ? custom.supportedModes
    : ['text-to-video', 'image-to-video', 'first-last-frame', 'reference-to-video'];
  const isMiniOrFast = /(?:mini|fast|flash|lite)/i.test(model);
  const supportsLong = /(?:seedance-2\.[56]|magi-2|happywan)/i.test(model);
  const resolutions = /mini/i.test(model) ? ['480p', '720p'] : ['480p', '720p', '1080p'];
  const maxDuration = supportsLong ? 30 : 15;
  const durations = Array.from({ length: maxDuration - 4 + 1 }, (_, i) => i + 4);
  const priceUsdByResolution: Record<string, number> = isMiniOrFast
    ? { '480p': 0.03, '720p': 0.06, '1080p': 0.1 }
    : { '480p': 0.05, '720p': 0.1, '1080p': 0.18 };
  return {
    supportedModes: modes,
    supportsFirstLastFrame: custom?.supportsFirstLastFrame ?? modes.includes('first-last-frame'),
    supportsReferenceImages: custom?.supportsReferenceImages ?? modes.includes('reference-to-video'),
    supportsAudioOutput: custom?.supportsAudioOutput ?? true,
    priceUnit: custom?.priceUnit ?? ('second' as const),
    priceUsd: custom?.priceUsd ?? priceUsdByResolution['720p'],
    priceUsdByResolution: custom?.priceUsdByResolution ?? priceUsdByResolution,
    capabilities: {
      aspectRatios: ['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
      resolutions,
      durations,
      minDuration: 4,
      maxDuration,
      defaultDuration: 5,
      defaultResolution: '720p',
      ...custom?.capabilities,
    },
  };
}

const standardVoices = ['alloy', 'ash', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'];
const miniVoices = [...standardVoices, 'ballad', 'verse', 'marin', 'cedar'];
const nonSpeech = /whisper|transcrib|transcription|recognition|(?:^|[-_/])(?:asr|stt|realtime)(?:[-_/]|$)|seed-audio|gpt-(?:4o-)?audio/i;

function speechFeatures(id: string, ark: boolean, custom?: ModelDescriptor): Partial<ModelDescriptor> {
  const voices = /^tts-1(?:-hd)?$/.test(id) ? standardVoices
    : /^gpt-4o-mini-tts(?:-2025-12-15)?$/.test(id) ? miniVoices : undefined;
  const declared = custom?.categories.includes('TEXT-TO-SPEECH') || custom?.supportedModes?.includes('text-to-speech');
  if (ark || nonSpeech.test(id) || (!voices && !declared)) {
    const reason = 'No compatible TTS endpoint. 此模型不支持当前渠道的语音合成（TTS），请选择可用模型。';
    return { available: false, categories: [], supportedModes: [], disabledReason: reason, unavailableReason: reason };
  }
  return {
    categories: ['TEXT-TO-SPEECH'], supportedModes: ['text-to-speech'],
    ...(voices && !custom?.capabilities?.voices?.length && !custom?.capabilities?.defaultVoice && {
      capabilities: { ...custom?.capabilities, voices: [...voices], defaultVoice: 'alloy' },
    }),
  };
}

export async function listCompatibleModels(opts: {
  providerId: string;
  baseUrl: string;
  apiKey?: string;
  customModels?: ModelDescriptor[];
  forceRefresh?: boolean;
  preview?: boolean;
  signal?: AbortSignal;
  onCatalogFailure?: (error?: unknown) => void;
}): Promise<ModelDescriptor[]> {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const customSig = (opts.customModels ?? []).map((m) => m.id).join(',');
  const cacheKey = `${opts.providerId}:${baseUrl}:${opts.apiKey ? opts.apiKey.slice(-6) : ''}:${customSig}`;
  const now = Date.now();
  const useCache = !opts.preview && !opts.forceRefresh && !opts.signal;
  const cached = compatibleModelsCache.get(cacheKey);
  if (useCache && cached && now - cached.fetchedAt < COMPATIBLE_MODELS_TTL_MS) {
    return cached.models;
  }
  if (useCache) {
    const inflight = compatibleModelsInFlight.get(cacheKey);
    if (inflight) return inflight;
  }

  const run = (async (): Promise<ModelDescriptor[]> => {
    const results = new Map<string, ModelDescriptor>();
    const ark = isArkProvider(opts.providerId, opts.baseUrl);
    for (const custom of opts.customModels ?? []) {
      results.set(custom.id, {
        ...custom,
        ...(ark && custom.modality === 'image' && arkImageFeatures(custom.id, custom)),
        ...(custom.modality === 'audio' && speechFeatures(custom.id, ark, custom)),
        ...(custom.modality === 'video' &&
          (isArkVideoModel(opts.providerId, opts.baseUrl, custom.id)
            ? arkVideoFeatures(custom.id, custom)
            : isCompatibleVideoModel(opts.providerId, opts.baseUrl, custom.id)
              ? relayVideoFeatures(custom.id, custom)
              : {})),
        providerId: opts.providerId,
        providerKind: 'openai-compatible',
      });
    }

    try {
      const res = await requestCompatibleApi(opts, '/models');
      const json = res.ok
        ? ((await res.json().catch(() => null)) as {
            data?: Array<{ id?: string; owned_by?: string; supported_endpoint_types?: string[] }>;
          } | null)
        : null;
      if (!Array.isArray(json?.data)) {
        opts.onCatalogFailure?.();
        return [...results.values()];
      }
      for (const row of json.data) {
        const id = typeof row?.id === 'string' ? row.id.trim() : '';
        if (!id || results.has(id)) continue;
        const lower = id.toLowerCase();
        const endpointTypes = Array.isArray(row?.supported_endpoint_types) ? row.supported_endpoint_types : undefined;
        const video = isArkVideoModel(opts.providerId, opts.baseUrl, id)
          ? arkVideoFeatures(id)
          : isCompatibleVideoModel(opts.providerId, opts.baseUrl, id, endpointTypes)
            ? relayVideoFeatures(id)
            : undefined;
        const modality = video ? 'video' : /tts|speech|audio/.test(lower) || nonSpeech.test(id)
          ? 'audio'
          : /dall-e|image|flux|sdxl|gpt-image|(?:^|\/)(?:doubao-)?seedream(?:[-.]|$)/.test(lower)
            ? 'image'
            : 'text';
        results.set(id, {
          id,
          name: id,
          displayName: id,
          providerId: opts.providerId,
          providerKind: 'openai-compatible',
          modality,
          categories: video?.supportedModes.map((mode) => mode.toUpperCase()) ??
            [modality === 'image' ? 'TEXT-TO-IMAGE' : 'LLM'],
          ...(modality === 'audio' && speechFeatures(id, ark)),
          ...(ark && modality === 'image' && arkImageFeatures(id)),
          ...video,
          costTier: 'standard',
        });
      }
      const list = [...results.values()];
      if (!opts.preview) compatibleModelsCache.set(cacheKey, { fetchedAt: Date.now(), models: list });
      return list;
    } catch (error) {
      opts.onCatalogFailure?.(error);
      return [...results.values()];
    }
  })().finally(() => {
    if (!opts.preview) compatibleModelsInFlight.delete(cacheKey);
  });

  if (!opts.preview) compatibleModelsInFlight.set(cacheKey, run);
  return run;
}

export interface CompatibleTextOptions {
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  conversationKey?: string;
  model: string;
  messages: ChatMessage[];
  tools?: ChatToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  responseFormat?: { type: 'json_object' | 'text' };
  onDelta?: (delta: string) => void | Promise<void>;
  onReasoningDelta?: (delta: string) => void | Promise<void>;
  signal?: AbortSignal;
  redirect?: RequestRedirect;
  httpError?: (status: number | undefined, body: unknown) => Error;
}

function parseCompatibleUsage(raw: unknown): AtlasTextResponse['usage'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v.trim());
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return undefined;
  };
  const promptTokens = num(u.prompt_tokens) ?? num(u.input_tokens);
  const completionTokens = num(u.completion_tokens) ?? num(u.output_tokens);
  const totalTokens =
    num(u.total_tokens) ??
    (promptTokens !== undefined || completionTokens !== undefined
      ? (promptTokens ?? 0) + (completionTokens ?? 0)
      : undefined);
  const costUsd = num(u.cost_usd) ?? num(u.costUsd) ?? num(u.total_cost) ?? num(u.cost);
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined &&
    costUsd === undefined
  ) {
    return undefined;
  }
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
  };
}

export function applyOpenCodeSession(url: URL, headers: Headers, conversationKey?: string) {
  const isOpenCodeGo = url.href === 'https://opencode.ai/inference/go/openai/v1/chat/completions';
  if (isOpenCodeGo) {
    const sessionId = conversationKey
      ? createHash('sha256').update(conversationKey).digest('hex')
      : randomUUID();
    headers.set('x-opencode-session', sessionId);
  } else {
    headers.delete('x-opencode-session');
  }
  return isOpenCodeGo;
}

export async function generateCompatibleText(opts: CompatibleTextOptions): Promise<AtlasTextResponse> {
  const useStream = Boolean(opts.stream || opts.onDelta);
  const url = appendTextPath(new URL(opts.baseUrl), 'chat/completions');
  const headers = new Headers(compatHeaders(opts.apiKey, {
    'Content-Type': 'application/json',
    ...opts.headers,
  }));
  const isOpenCodeGo = applyOpenCodeSession(url, headers, opts.conversationKey);

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      stream: useStream,
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
      ...(opts.maxTokens !== undefined ? { max_tokens: opts.maxTokens } : {}),
      ...(opts.responseFormat ? { response_format: opts.responseFormat } : {}),
      ...(opts.tools?.length ? { tools: opts.tools, tool_choice: 'auto' } : {}),
    }),
    redirect: isOpenCodeGo ? 'error' : opts.redirect,
    signal: opts.signal ?? AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    if (opts.httpError) throw opts.httpError(response.status, await readErrorBody(response));
    const errText = await response.text().catch(() => '');
    throw new Error(`Compatible chat failed (HTTP ${response.status}): ${errText.slice(0, 400)}`);
  }

  if (!useStream) {
    const json = (await response.json()) as any;
    if (json?.error != null && opts.httpError) throw opts.httpError(undefined, json);
    const choice = json?.choices?.[0];
    const reasoning = choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? undefined;
    const usage = parseCompatibleUsage(json?.usage);
    return {
      content: choice?.message?.content ?? '',
      ...(reasoning ? { reasoning } : {}),
      toolCalls: Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [],
      finishReason: choice?.finish_reason,
      ...(usage ? { usage } : {}),
    };
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Compatible chat stream has no body');
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  let finishReason: string | undefined;
  let usage: AtlasTextResponse['usage'] | undefined;
  const toolMap = new Map<number, ChatToolCall>();

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    if (done && buffer) buffer += '\n';
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line || !line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (raw === '[DONE]') continue;
      let chunk: any;
      try {
        chunk = JSON.parse(raw);
      } catch {
        continue;
      }
      if (chunk?.error != null && opts.httpError) {
        void reader.cancel().catch(() => {});
        throw opts.httpError(undefined, chunk);
      }
      const chunkUsage = parseCompatibleUsage(chunk?.usage);
      if (chunkUsage) usage = chunkUsage;
      const choice = chunk?.choices?.[0];
      if (!choice) continue;
      if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason;
      const delta = choice.delta;
      if (!delta) continue;
      const reasoningPiece =
        typeof delta.reasoning_content === 'string' && delta.reasoning_content
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string' && delta.reasoning
            ? delta.reasoning
            : '';
      if (reasoningPiece) {
        reasoning += reasoningPiece;
        await opts.onReasoningDelta?.(reasoningPiece);
      }
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        await opts.onDelta?.(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          let idx: number;
          if (typeof tc.index === 'number') {
            idx = tc.index;
          } else if (typeof tc.id === 'string' && tc.id) {
            const matched = [...toolMap.entries()].find(([, v]) => v.id === tc.id);
            idx = matched ? matched[0] : toolMap.size;
          } else {
            idx = Math.max(0, toolMap.size - 1);
          }
          const existing = toolMap.get(idx) ?? {
            id: tc.id || `call_${idx}`,
            type: 'function' as const,
            function: { name: '', arguments: '' },
          };
          if (typeof tc.id === 'string' && tc.id) existing.id = tc.id;
          if (typeof tc.function?.name === 'string' && tc.function.name) {
            if (existing.function.name !== tc.function.name) {
              existing.function.name += tc.function.name;
            }
          }
          if (typeof tc.function?.arguments === 'string') existing.function.arguments += tc.function.arguments;
          toolMap.set(idx, existing);
        }
      }
    }
    if (done) break;
  }

  return {
    content,
    ...(reasoning ? { reasoning } : {}),
    toolCalls: [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v),
    finishReason,
    ...(usage ? { usage } : {}),
  };
}

function compatibleErrorDetail(body: unknown, apiKey?: string) {
  const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  const error = obj?.error ?? body;
  let message = typeof error === 'string'
    ? error
    : error && typeof error === 'object'
      ? [
          (error as Record<string, unknown>).code,
          (error as Record<string, unknown>).message,
          (error as Record<string, unknown>).detail,
        ].filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).join(' ')
      : '';
  if (!message && obj) {
    message = [obj.detail, obj.message, obj.msg]
      .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      .join(' ');
  }
  const safe = apiKey?.trim() ? message.replaceAll(apiKey.trim(), '***') : message;
  return safe.replace(/Bearer\s+\S+|https?:\/\/\S+|data:image\/\S+/gi, '***').slice(0, 400);
}

const maxImageBytes = 30 * 1024 * 1024;

export async function arkImageInput(input: string | Buffer, validateOnly = false) {
  let bytes: Buffer;
  if (typeof input === 'string') {
    const value = input.trim();
    if (/^https?:\/\//i.test(value) && URL.canParse(value)) return value;
    if (/^data:/i.test(value)) {
      if (!/^data:image\/(?:png|jpeg|webp|gif|bmp|tiff|heic|heif);base64,[a-z0-9+/]+=*$/i.test(value)) {
        throw new Error('Invalid Ark source image data URL.');
      }
      bytes = Buffer.from(value.slice(value.indexOf(',') + 1), 'base64');
    } else {
      const file = await open(value, 'r').catch(() => { throw new Error('Cannot read Ark source image. 请检查原图文件。'); });
      try {
        const info = await file.stat();
        if (!info.isFile() || info.size > maxImageBytes) throw new Error('Invalid Ark source image. 请选择不超过 30 MB 的图片。');
        bytes = validateOnly ? (await file.read(Buffer.alloc(Math.min(info.size, 12)))).buffer : await file.readFile();
      } finally {
        await file.close();
      }
    }
  } else {
    bytes = input;
  }
  const header = bytes.subarray(0, 12).toString('latin1');
  const format = header.startsWith('\xff\xd8\xff') ? 'jpeg' : header.startsWith('\x89PNG') ? 'png'
    : header.startsWith('RIFF') && header.endsWith('WEBP') ? 'webp' : header.startsWith('GIF8') ? 'gif'
    : header.startsWith('BM') ? 'bmp' : /^(II\x2a\x00|MM\x00\x2a)/.test(header) ? 'tiff'
    : /ftyp(heic|heix)/.test(header) ? 'heic' : /ftyp(mif1|heif)/.test(header) ? 'heif' : undefined;
  if (!format || bytes.length > maxImageBytes) throw new Error('Invalid or oversized Ark source image. 请选择不超过 30 MB 的有效图片。');
  return validateOnly ? format : toAtlasMediaInput(bytes, `image/${format}`);
}

export async function generateCompatibleImage(opts: ImageGenerationRequest & {
  baseUrl: string;
  apiKey?: string;
  model: string;
  descriptor?: ModelDescriptor;
  size?: string;
  n?: number;
}): Promise<Array<{ buffer: Buffer; mimeType: string }>> {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const refs = opts.referenceImages ?? [];
  const { size = opts.size, error } = compatibleImageSpec(opts.providerId ?? '', baseUrl, opts.descriptor ?? opts.model, opts, refs.length);
  if (error) throw new Error(error);
  for (const input of refs) {
    await validateProviderMediaInput(input, 'image', { signal: opts.signal });
  }
  const images = await Promise.all(refs.map(input => arkImageInput(input)));
  const prompt = images.length && !opts.prompt.trim() ? 'Enhance details while preserving the original subject and composition.' : opts.prompt;
  const res = await fetch(`${baseUrl}/images/generations`, {
    method: 'POST',
    redirect: images.length ? 'error' : 'follow',
    headers: compatHeaders(opts.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      model: opts.model,
      prompt,
      ...(images.length && { image: images.length === 1 ? images[0] : images }),
      ...(size ? { size } : {}),
      ...(opts.n ? { n: opts.n } : {}),
    }),
    signal: opts.signal ?? AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    const body = res.headers.get('content-type')?.includes('json') ? await readErrorBody(res) : await res.text().catch(() => '');
    throw new Error(`Compatible image failed (HTTP ${res.status}): ${compatibleErrorDetail(body, opts.apiKey)}`);
  }
  const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
  const items = Array.isArray(json?.data) ? json.data : [];
  if (!items.length) throw new Error('Compatible endpoint returned no images');

  const out: Array<{ buffer: Buffer; mimeType: string }> = [];
  for (const item of items.slice(0, 4)) {
    if (typeof item.b64_json === 'string') {
      const buffer = Buffer.from(item.b64_json, 'base64');
      out.push({ buffer, mimeType: buffer[0] === 0xff && buffer[1] === 0xd8 ? 'image/jpeg' : 'image/png' });
    } else if (typeof item.url === 'string') {
      const downloaded = await downloadMediaOutput(item.url, { signal: opts.signal });
      out.push({ buffer: downloaded.buffer, mimeType: downloaded.mimeType });
    }
  }
  return out;
}

interface ArkTask {
  id?: string;
  status?: string;
  content?: { video_url?: string };
  error?: { code?: string; message?: string };
}

type ArkVideoOptions = VideoGenerationRequest & { baseUrl: string; apiKey: string; model: string };

async function arkVideoContent(opts: ArkVideoOptions) {
  const mode = opts.mode ? normalizeVideoMode(opts.mode)
    : opts.lastImage ? 'first-last-frame' : opts.image ? 'image-to-video'
      : opts.referenceImages?.length ? 'reference-to-video' : 'text-to-video';
  if (!arkVideoModes(opts.model).includes(mode) || opts.video || opts.audio) {
    throw new Error(`Ark model ${opts.model} does not support this video input mode (${mode}).`);
  }
  const refs = opts.referenceImages?.filter(ref => ref !== opts.image && ref !== opts.lastImage) ?? [];
  if (mode !== 'reference-to-video' && refs.length) {
    throw new Error('Ark reference images require reference-to-video mode without first or last frames.');
  }
  if ((mode === 'image-to-video' || mode === 'first-last-frame') !== Boolean(opts.image) ||
      (mode === 'first-last-frame') !== Boolean(opts.lastImage) ||
      (mode === 'reference-to-video' && !refs.length)) {
    throw new Error(`Check first frame, last frame and reference images for Ark ${mode}.`);
  }
  const photo = async (input: string | Buffer, role: string) => {
    await validateProviderMediaInput(input, 'image', { signal: opts.signal });
    return {
      type: 'image_url', role, image_url: { url: await toAtlasMediaInput(input) },
    };
  };
  return [
    ...(opts.prompt.trim() ? [{ type: 'text', text: opts.prompt }] : []),
    ...(opts.image ? [await photo(opts.image, 'first_frame')] : []),
    ...(opts.lastImage ? [await photo(opts.lastImage, 'last_frame')] : []),
    ...await Promise.all(refs.map(ref => photo(ref, 'reference_image'))),
  ];
}

function rememberArkTask(accepted: Map<string, Promise<string>>, key: string, pending: Promise<string>) {
  accepted.set(key, pending);
  const forget = () => accepted.delete(key);
  void pending.then(() => setTimeout(forget, 60 * 60_000).unref(), forget);
}

export async function generateArkVideo(opts: ArkVideoOptions, accepted: Map<string, Promise<string>>) {
  const tasks = '/contents/generations/tasks';
  const timeout = AbortSignal.timeout(20 * 60_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  signal.throwIfAborted();
  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) throw new Error('Install FFmpeg before generating Ark videos.');
  const taskRequest = async (endpoint: string, body?: Record<string, unknown>): Promise<ArkTask> => {
    const response = await requestCompatibleApi({ ...opts, signal }, endpoint, body);
    const task = (response.ok ? await response.json().catch(() => {
      throw new Error('Ark returned invalid video task JSON.');
    }) : await readErrorBody(response)) as ArkTask | undefined;
    if (!response.ok || task?.error) {
      const reason = response.ok ? '' : ` (HTTP ${response.status})`;
      throw new Error(`Ark video ${body ? 'submission' : 'generation'} failed${reason} ${compatibleErrorDetail(task, opts.apiKey)}`);
    }
    if (!task) throw new Error('Ark returned an empty video task response.');
    return task;
  };
  const payload = {
    model: opts.model,
    content: await arkVideoContent(opts),
    duration: opts.duration,
    resolution: opts.resolution,
    ratio: opts.image || opts.aspectRatio === 'auto' ? 'adaptive' : opts.aspectRatio,
    generate_audio: opts.model.includes('-1-0-') ? undefined : opts.generateAudio,
    seed: opts.extraParams?.seed,
  };
  const submit = async () => {
    const { id } = await taskRequest(tasks, payload);
    if (typeof id !== 'string' || !id.trim()) throw new Error('Ark did not return a video task ID.');
    return id;
  };
  const key = opts.idempotencyKey && createHash('sha256')
    .update(JSON.stringify([opts.baseUrl, opts.apiKey, opts.idempotencyKey, payload])).digest('hex');
  signal.throwIfAborted();
  await opts.beforeDispatch?.();
  if (key && !accepted.has(key)) rememberArkTask(accepted, key, submit());
  const id = await (key ? accepted.get(key)! : submit());
  for (;;) {
    const task = await taskRequest(`${tasks}/${encodeURIComponent(id)}`);
    if (task.status === 'succeeded') {
      const url = URL.parse(task.content?.video_url ?? '');
      if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Ark task succeeded without a valid video_url.');
      }
      const response = await fetch(url.href, { signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
      if (!response.ok) throw new Error(`Ark video download failed (HTTP ${response.status}).`);
      const buffer = Buffer.from(await response.arrayBuffer());
      await validateMp4Buffer(buffer, ffmpeg, signal);
      return { predictionId: id, outputs: [{ buffer, mimeType: 'video/mp4' }] };
    }
    if (task.status !== 'queued' && task.status !== 'running') {
      const status = ['failed', 'expired', 'cancelled'].find(value => value === task.status);
      throw new Error(`Ark video task did not complete (${status ?? 'unknown status'}).`);
    }
    await opts.onProgress?.(task.status);
    await delay(3000, undefined, { signal });
  }
}

function computeRelayVideoSize(aspectRatio?: string, resolution?: string): string {
  const res = (resolution || '720p').toLowerCase();
  const base = res.includes('1080') ? 1080 : res.includes('480') ? 480 : 720;
  const ratio = (aspectRatio || '16:9').trim();
  const table: Record<number, Record<string, string>> = {
    480: { '16:9': '854x480', '9:16': '480x854', '1:1': '480x480', '4:3': '640x480', '3:4': '480x640', '21:9': '1120x480' },
    720: { '16:9': '1280x720', '9:16': '720x1280', '1:1': '720x720', '4:3': '960x720', '3:4': '720x960', '21:9': '1680x720' },
    1080: { '16:9': '1920x1080', '9:16': '1080x1920', '1:1': '1080x1080', '4:3': '1440x1080', '3:4': '1080x1440', '21:9': '2520x1080' },
  };
  return table[base]?.[ratio] ?? table[720]['16:9'];
}

async function relayMediaBytes(
  input: string | Buffer,
  fallbackMime: string,
  signal: AbortSignal,
): Promise<{ buffer: Buffer; mime: string; ext: string }> {
  let buf: Buffer;
  let mime = fallbackMime;
  if (Buffer.isBuffer(input)) {
    buf = input;
  } else {
    const trimmed = input.trim();
    if (/^data:([^;]+);base64,(.+)$/i.test(trimmed)) {
      const idx = trimmed.indexOf(',');
      mime = trimmed.slice(5, trimmed.indexOf(';')) || fallbackMime;
      buf = Buffer.from(trimmed.slice(idx + 1), 'base64');
    } else if (/^https?:\/\//i.test(trimmed)) {
      const dl = await downloadMediaOutput(trimmed, { signal });
      buf = dl.buffer;
      mime = dl.mimeType || fallbackMime;
    } else {
      buf = await readFile(trimmed);
    }
  }
  if (!mime || mime === 'application/octet-stream') {
    const header = buf.subarray(0, 12).toString('latin1');
    if (header.startsWith('\xff\xd8\xff')) mime = 'image/jpeg';
    else if (header.startsWith('\x89PNG')) mime = 'image/png';
    else if (header.startsWith('RIFF') && header.endsWith('WEBP')) mime = 'image/webp';
    else if (header.slice(4, 8) === 'ftyp') mime = 'video/mp4';
    else mime = fallbackMime;
  }
  const ext = mime.includes('jpeg') || mime.includes('jpg')
    ? 'jpg'
    : mime.includes('webp')
      ? 'webp'
      : mime.includes('mp4')
        ? 'mp4'
        : mime.includes('wav')
          ? 'wav'
          : mime.includes('mpeg') || mime.includes('mp3')
            ? 'mp3'
            : 'png';
  return { buffer: buf, mime, ext };
}

async function relayMediaBlob(
  input: string | Buffer,
  fallbackMime: string,
  signal: AbortSignal,
): Promise<{ blob: Blob; ext: string; mime: string }> {
  const { buffer, mime, ext } = await relayMediaBytes(input, fallbackMime, signal);
  return { blob: new Blob([new Uint8Array(buffer)], { type: mime }), ext, mime };
}

interface RelayVideoTaskPayload {
  id?: string;
  task_id?: string;
  logical_task_id?: string;
  remote_id?: string;
  status?: string;
  state?: string;
  has_video?: boolean;
  url?: string;
  video_url?: string;
  result_url?: string;
  content_url?: string;
  content?: { video_url?: string; url?: string } | null;
  error?: { message?: string } | string;
  error_message?: string;
  error_code?: string;
  reason_code?: string;
  next_action?: string;
  msg?: string;
  message?: string;
  detail?: string;
}

function unwrapRelayVideoEnvelope(raw: unknown): RelayVideoTaskPayload {
  if (!raw || typeof raw !== 'object') throw new Error('Relay returned empty video payload.');
  const obj = raw as Record<string, unknown>;
  if ('code' in obj && obj.code !== undefined && obj.code !== 0 && obj.code !== '0') {
    const errMsg =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.msg === 'string'
          ? obj.msg
          : 'Relay video request failed';
    throw new Error(errMsg);
  }
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    return obj.data as RelayVideoTaskPayload;
  }
  return obj as RelayVideoTaskPayload;
}

async function downloadRelayMediaWithAuth(
  url: string,
  originBaseUrl: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<Buffer> {
  const allowedOrigin = new URL(originBaseUrl).origin;
  let current = new URL(url, allowedOrigin).href;
  for (let hop = 0; hop < 5; hop++) {
    const parsed = new URL(current);
    const sameOrigin = parsed.origin === allowedOrigin;
    const res = await fetch(current, {
      method: 'GET',
      headers: sameOrigin ? compatHeaders(apiKey) : { 'User-Agent': 'OpenTV/1.0' },
      redirect: 'manual',
      signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Video download redirect missing Location (HTTP ${res.status}).`);
      current = new URL(location, current).href;
      continue;
    }
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Video content download failed (HTTP ${res.status}): ${errBody.slice(0, 200)}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }
  throw new Error('Video content download redirected too many times.');
}

interface OpenPixVideoModelCap {
  id?: string;
  durations?: number[];
  resolutions?: string[];
  aspect_ratios?: string[];
  generate_audio?: boolean[];
  media?: {
    first_frame?: boolean;
    last_frame?: boolean;
    reference_image?: { min?: number; max?: number } | false;
    reference_video?: { min?: number; max?: number } | false;
    reference_audio?: { min?: number; max?: number } | false;
  };
}

const openPixCapsCache = new Map<string, { fetchedAt: number; byId: Map<string, OpenPixVideoModelCap> }>();

async function fetchOpenPixVideoModelCap(
  baseUrl: string,
  modelId: string,
  signal: AbortSignal,
): Promise<OpenPixVideoModelCap | undefined> {
  const now = Date.now();
  const cached = openPixCapsCache.get(baseUrl);
  if (cached && now - cached.fetchedAt < 5 * 60_000) {
    return cached.byId.get(modelId);
  }
  try {
    const res = await fetch(`${baseUrl}/videos/models`, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'OpenTV/1.0' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!res.ok) return undefined;
    const raw = (await res.json().catch(() => null)) as { data?: OpenPixVideoModelCap[] } | OpenPixVideoModelCap[] | null;
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
    const byId = new Map<string, OpenPixVideoModelCap>();
    for (const item of list) {
      if (typeof item?.id === 'string' && item.id.trim()) {
        byId.set(item.id.trim(), item);
      }
    }
    openPixCapsCache.set(baseUrl, { fetchedAt: now, byId });
    return byId.get(modelId);
  } catch {
    return undefined;
  }
}

function pickNearestNumber(target: number, allowed?: number[]): number {
  if (!Array.isArray(allowed) || !allowed.length) return target;
  if (allowed.includes(target)) return target;
  return allowed.reduce((best, candidate) =>
    Math.abs(candidate - target) < Math.abs(best - target) ? candidate : best,
  );
}

function pickAllowedResolution(requested: string | undefined, allowed?: string[]): string | undefined {
  const norm = (requested || '720p').trim().toLowerCase();
  const withP = /^\d+$/.test(norm) ? `${norm}p` : norm;
  if (!Array.isArray(allowed) || !allowed.length) return withP;
  const exact = allowed.find((item) => item.toLowerCase() === withP);
  if (exact) return exact;
  const rank = (v: string) => {
    const l = v.toLowerCase();
    if (l.includes('4k') || l.includes('2160')) return 2160;
    if (l.includes('2k') || l.includes('1440')) return 1440;
    if (l.includes('1080')) return 1080;
    if (l.includes('720')) return 720;
    if (l.includes('480')) return 480;
    return Number.parseInt(l, 10) || 720;
  };
  const targetRank = rank(withP);
  const lowerOrEqual = allowed.filter((item) => rank(item) <= targetRank);
  if (lowerOrEqual.length) {
    return lowerOrEqual.reduce((best, cur) => (rank(cur) > rank(best) ? cur : best));
  }
  return allowed.reduce((best, cur) => (rank(cur) < rank(best) ? cur : best));
}

async function uploadOpenPixVideoMedia(
  baseUrl: string,
  apiKey: string,
  input: string | Buffer,
  fallbackMime: string,
  signal: AbortSignal,
): Promise<string> {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const parsed = URL.parse(trimmed);
    if (
      parsed &&
      parsed.protocol === 'https:' &&
      /(?:^|\.)(?:openpix\.cc|manxiaobai\.(?:online|top|com|cn))$/i.test(parsed.hostname)
    ) {
      return trimmed;
    }
  }
  const { buffer, mime } = await relayMediaBytes(input, fallbackMime, signal);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const initRes = await fetch(`${baseUrl}/video-uploads`, {
    method: 'POST',
    headers: compatHeaders(apiKey, { 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ sha256, bytes: buffer.length, mime }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
  });
  const initRaw = (await initRes.json().catch(() => null)) as {
    id?: string;
    offset?: number;
    chunk_bytes?: number;
    url?: string;
    error?: unknown;
    message?: string;
  } | null;
  if (!initRes.ok || !initRaw) {
    throw new Error(
      `Reference media upload init failed (HTTP ${initRes.status}): ${compatibleErrorDetail(initRaw, apiKey)}`,
    );
  }
  let state = initRaw;
  const uploadId = state.id;
  const chunkBytes =
    typeof state.chunk_bytes === 'number' && state.chunk_bytes > 0
      ? state.chunk_bytes
      : 4 * 1024 * 1024;
  while (!state.url) {
    if (!uploadId) throw new Error('Reference media upload did not return an upload ID.');
    const offset = typeof state.offset === 'number' ? state.offset : 0;
    if (offset < 0 || offset >= buffer.length) {
      throw new Error(`Invalid reference media upload offset (${offset}).`);
    }
    const chunk = buffer.subarray(offset, Math.min(buffer.length, offset + chunkBytes));
    const putRes = await fetch(`${baseUrl}/video-uploads/${encodeURIComponent(uploadId)}/${offset}`, {
      method: 'PUT',
      headers: compatHeaders(apiKey, { 'Content-Type': 'application/octet-stream', Accept: 'application/json' }),
      body: new Uint8Array(chunk),
      signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
    });
    const putRaw = (await putRes.json().catch(() => null)) as typeof initRaw;
    if (!putRes.ok || !putRaw) {
      throw new Error(
        `Reference media chunk upload failed (HTTP ${putRes.status}): ${compatibleErrorDetail(putRaw, apiKey)}`,
      );
    }
    if (!putRaw.url && (typeof putRaw.offset !== 'number' || putRaw.offset <= offset)) {
      throw new Error('Reference media upload offset did not advance.');
    }
    state = putRaw;
  }
  return state.url;
}

async function generateOpenPixRelayVideo(opts: ArkVideoOptions) {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const timeout = AbortSignal.timeout(20 * 60_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  signal.throwIfAborted();

  const { ffmpeg } = await resolveMediaBinaries();
  const cap = await fetchOpenPixVideoModelCap(baseUrl, opts.model, signal);
  const normalizedMode = opts.mode ? normalizeVideoMode(opts.mode, opts.model) : undefined;
  const refs = opts.referenceImages ?? [];
  const supportsFirstFrame = cap?.media?.first_frame !== false;
  const useReferenceMode =
    !supportsFirstFrame ||
    normalizedMode === 'reference-to-video' ||
    refs.length > 0 ||
    Boolean(opts.video) ||
    Boolean(opts.audio);

  const media: Array<{ role: string; url: string }> = [];
  if (useReferenceMode) {
    const allImages = [...(opts.image ? [opts.image] : []), ...refs.filter((r) => r !== opts.image)];
    for (const img of allImages) {
      const url = await uploadOpenPixVideoMedia(baseUrl, opts.apiKey, img, 'image/png', signal);
      media.push({ role: 'reference_image', url });
    }
    if (opts.video) {
      const url = await uploadOpenPixVideoMedia(baseUrl, opts.apiKey, opts.video, 'video/mp4', signal);
      media.push({ role: 'reference_video', url });
    }
    if (opts.audio) {
      const url = await uploadOpenPixVideoMedia(baseUrl, opts.apiKey, opts.audio, 'audio/mpeg', signal);
      media.push({ role: 'reference_audio', url });
    }
  } else {
    if (opts.image) {
      const url = await uploadOpenPixVideoMedia(baseUrl, opts.apiKey, opts.image, 'image/png', signal);
      media.push({ role: 'first_frame', url });
    }
    if (opts.lastImage && cap?.media?.last_frame !== false) {
      const url = await uploadOpenPixVideoMedia(baseUrl, opts.apiKey, opts.lastImage, 'image/png', signal);
      media.push({ role: 'last_frame', url });
    }
  }

  const rawDuration = Math.max(4, Math.min(30, Math.round(opts.duration || 5)));
  const duration = pickNearestNumber(rawDuration, cap?.durations);
  const resolution = pickAllowedResolution(opts.resolution, cap?.resolutions);
  const requestedRatio = opts.aspectRatio?.trim();
  const aspectRatio =
    requestedRatio && requestedRatio !== 'auto'
      ? !cap?.aspect_ratios?.length || cap.aspect_ratios.includes(requestedRatio)
        ? requestedRatio
        : cap.aspect_ratios[0]
      : undefined;

  const body: Record<string, unknown> = {
    model: opts.model,
    prompt: opts.prompt || '',
    duration,
  };
  if (resolution) body.resolution = resolution;
  if (aspectRatio) body.aspect_ratio = aspectRatio;
  if (media.length) body.media = media;
  if (!cap?.generate_audio || cap.generate_audio.length > 0) {
    const wantAudio = opts.generateAudio !== false;
    if (!cap?.generate_audio || cap.generate_audio.includes(wantAudio)) {
      body.generate_audio = wantAudio;
    }
  }

  const requestId = opts.idempotencyKey
    ? `sig_${createHash('sha256').update(`${opts.model}:${opts.idempotencyKey}`).digest('hex').slice(0, 32)}`
    : randomUUID();

  await opts.beforeDispatch?.();
  let taskId = '';
  let needsReceiptPoll = false;
  try {
    const createRes = await fetch(`${baseUrl}/videos/requests/${encodeURIComponent(requestId)}`, {
      method: 'POST',
      headers: compatHeaders(opts.apiKey, { 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    });
    const createRaw = createRes.headers.get('content-type')?.includes('json')
      ? await createRes.json().catch(() => null)
      : await createRes.text().catch(() => '');
    if (createRes.status >= 500 || createRes.status === 429 || createRes.status === 409) {
      needsReceiptPoll = true;
    } else if (!createRes.ok) {
      throw new Error(
        `Video submission failed (HTTP ${createRes.status}): ${compatibleErrorDetail(createRaw, opts.apiKey)}`,
      );
    } else {
      const created = unwrapRelayVideoEnvelope(createRaw);
      taskId = (created.remote_id || created.task_id || created.id || '').trim();
      if (!taskId) needsReceiptPoll = true;
    }
  } catch (err) {
    if (signal.aborted || (err instanceof Error && err.message.startsWith('Video submission failed'))) {
      throw err;
    }
    needsReceiptPoll = true;
  }

  while (!taskId && needsReceiptPoll) {
    await delay(4000, undefined, { signal });
    const receiptRes = await fetch(`${baseUrl}/videos/requests/${encodeURIComponent(requestId)}`, {
      method: 'GET',
      headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    const receiptRaw = receiptRes.headers.get('content-type')?.includes('json')
      ? await receiptRes.json().catch(() => null)
      : null;
    if (receiptRes.status === 401 || receiptRes.status === 403) {
      throw new Error(`Video receipt lookup failed (HTTP ${receiptRes.status}): ${compatibleErrorDetail(receiptRaw, opts.apiKey)}`);
    }
    if (!receiptRes.ok) continue;
    const receipt = unwrapRelayVideoEnvelope(receiptRaw);
    const recovered = (receipt.remote_id || receipt.task_id || '').trim();
    if (recovered) {
      taskId = recovered;
      break;
    }
    if (receipt.state === 'rejected' || receipt.state === 'failed') {
      throw new Error(`Video submission rejected: ${compatibleErrorDetail(receiptRaw, opts.apiKey)}`);
    }
  }

  if (!taskId) throw new Error('Manxiaobai relay did not return a video task ID.');

  for (;;) {
    let pollDelayMs = 4000;
    let pollRes: Response;
    try {
      pollRes = await fetch(`${baseUrl}/videos/${encodeURIComponent(taskId)}`, {
        method: 'GET',
        headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      await delay(pollDelayMs, undefined, { signal });
      continue;
    }

    const retryAfter = Number.parseInt(pollRes.headers.get('retry-after') || '', 10);
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      pollDelayMs = Math.max(2000, Math.min(15_000, retryAfter * 1000));
    }
    if (pollRes.status === 429 || pollRes.status === 502 || pollRes.status === 503 || pollRes.status === 504) {
      await delay(pollDelayMs, undefined, { signal });
      continue;
    }
    const pollRaw = await pollRes.json().catch(() => null);
    if (!pollRes.ok) {
      throw new Error(
        `Video status query failed (HTTP ${pollRes.status}): ${compatibleErrorDetail(pollRaw, opts.apiKey)}`,
      );
    }
    const state = unwrapRelayVideoEnvelope(pollRaw);
    const statusLower = (state.status || '').toLowerCase();
    const mediaUrl = [
      state.video_url,
      state.result_url,
      state.url,
      state.content?.video_url,
      state.content?.url,
    ].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u));

    if (mediaUrl || statusLower === 'completed' || statusLower === 'succeeded' || statusLower === 'success') {
      const buffer = mediaUrl
        ? (await downloadMediaOutput(mediaUrl, { signal })).buffer
        : await downloadRelayMediaWithAuth(
            `${baseUrl}/videos/${encodeURIComponent(taskId)}/content`,
            baseUrl,
            opts.apiKey,
            signal,
          );
      if (ffmpeg) {
        await validateMp4Buffer(buffer, ffmpeg, signal);
      }
      return { predictionId: taskId, outputs: [{ buffer, mimeType: 'video/mp4' }] };
    }

    if (statusLower === 'failed' || statusLower === 'error' || statusLower === 'cancelled' || statusLower === 'canceled' || statusLower === 'expired') {
      const errDetail =
        typeof state.error === 'string'
          ? state.error
          : state.error?.message || state.error_message || state.message || state.msg || statusLower;
      throw new Error(`Video generation failed: ${errDetail}`);
    }

    await opts.onProgress?.(state.status || 'running');
    await delay(pollDelayMs, undefined, { signal });
  }
}

interface OnionCreateModelCap {
  id: string;
  allowedDurations: number[];
  allowedRatios: string[];
  resolutions: string[];
  maxImages?: number;
  maxVideos?: number;
  maxAudios?: number;
}

const onionCapsCache = new Map<string, { fetchedAt: number; byId: Map<string, OnionCreateModelCap> }>();

async function fetchOnionCreateModelCap(
  baseUrl: string,
  apiKey: string,
  modelId: string,
  signal: AbortSignal,
): Promise<OnionCreateModelCap | undefined> {
  const key = `${baseUrl}:${apiKey.slice(-6)}`;
  const now = Date.now();
  const cached = onionCapsCache.get(key);
  if (cached && now - cached.fetchedAt < 5 * 60_000) {
    return cached.byId.get(modelId);
  }
  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: compatHeaders(apiKey, { Accept: 'application/json' }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!res.ok) return undefined;
    const raw = (await res.json().catch(() => null)) as { data?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(raw?.data) ? raw.data : [];
    const byId = new Map<string, OnionCreateModelCap>();
    for (const row of rows) {
      const id = typeof row?.id === 'string' ? row.id.trim() : '';
      if (!id) continue;
      byId.set(id, {
        id,
        allowedDurations: Array.isArray(row.allowed_durations)
          ? row.allowed_durations.map((n) => Number(n)).filter((n) => Number.isFinite(n))
          : [],
        allowedRatios: Array.isArray(row.allowed_ratios)
          ? row.allowed_ratios.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim())
          : [],
        resolutions: Array.isArray(row.resolutions)
          ? row.resolutions.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim())
          : [],
        maxImages: typeof row.max_images === 'number' && Number.isFinite(row.max_images) ? row.max_images : undefined,
        maxVideos: typeof row.max_videos === 'number' && Number.isFinite(row.max_videos) ? row.max_videos : undefined,
        maxAudios: typeof row.max_audios === 'number' && Number.isFinite(row.max_audios) ? row.max_audios : undefined,
      });
    }
    onionCapsCache.set(key, { fetchedAt: now, byId });
    return byId.get(modelId);
  } catch {
    return undefined;
  }
}

async function uploadOnionCreateAsset(
  baseUrl: string,
  apiKey: string,
  input: string | Buffer,
  fallbackMime: string,
  namePrefix: string,
  signal: AbortSignal,
): Promise<string> {
  const { blob, ext } = await relayMediaBlob(input, fallbackMime, signal);
  const form = new FormData();
  form.append('file', blob, `${namePrefix}.${ext}`);
  const res = await fetch(`${baseUrl}/assets`, {
    method: 'POST',
    headers: compatHeaders(apiKey),
    body: form,
    signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
  });
  const raw = res.headers.get('content-type')?.includes('json')
    ? await res.json().catch(() => null)
    : await res.text().catch(() => '');
  if (!res.ok) {
    throw new Error(`OnionCreate asset upload failed (HTTP ${res.status}): ${compatibleErrorDetail(raw, apiKey)}`);
  }
  const data = unwrapRelayVideoEnvelope(raw);
  const id = (data.id || '').trim();
  if (!id) throw new Error('OnionCreate asset upload did not return an asset ID.');
  return id;
}

function formatOnionCreateError(message: string): string {
  if (message.includes('MEDIA_PARAMETER_ENUM_MISMATCH')) {
    return '生成失败：当前分辨率或画面参数不在该模型允许范围内，请按模型支持规格重试（积分已退回）。';
  }
  return message.replace(/\s*\(request_id:[^)]*\)/g, '').trim();
}

async function generateOnionCreateRelayVideo(opts: ArkVideoOptions) {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const timeout = AbortSignal.timeout(20 * 60_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  signal.throwIfAborted();

  const { ffmpeg } = await resolveMediaBinaries();
  const cap = await fetchOnionCreateModelCap(baseUrl, opts.apiKey, opts.model, signal);

  const refs = opts.referenceImages ?? [];
  const allImages: Array<string | Buffer> = [
    ...(opts.image ? [opts.image] : []),
    ...(opts.lastImage && opts.lastImage !== opts.image ? [opts.lastImage] : []),
    ...refs.filter((r) => r !== opts.image && r !== opts.lastImage),
  ];
  const maxImages = cap?.maxImages ?? 9;
  const maxVideos = cap?.maxVideos ?? 3;
  const maxAudios = cap?.maxAudios ?? 3;
  if (allImages.length > maxImages) {
    throw new Error(`洋葱创作模型 ${opts.model} 最多支持 ${maxImages} 张参考图（当前 ${allImages.length} 张）。`);
  }
  if (opts.video && maxVideos === 0) {
    throw new Error(`洋葱创作模型 ${opts.model} 不支持参考视频输入。`);
  }
  if (opts.audio && maxAudios === 0) {
    throw new Error(`洋葱创作模型 ${opts.model} 不支持参考音频输入。`);
  }

  const uploadJobs: Array<{ input: string | Buffer; mime: string; name: string }> = [
    ...allImages.map((input, idx) => ({ input, mime: 'image/png', name: `ref-${idx + 1}` })),
    ...(opts.video ? [{ input: opts.video, mime: 'video/mp4', name: 'ref-video' }] : []),
    ...(opts.audio ? [{ input: opts.audio, mime: 'audio/mpeg', name: 'ref-audio' }] : []),
  ];
  const assetIds: string[] = [];
  for (let i = 0; i < uploadJobs.length; i += 2) {
    const batch = uploadJobs.slice(i, i + 2);
    const ids = await Promise.all(
      batch.map((item) => uploadOnionCreateAsset(baseUrl, opts.apiKey, item.input, item.mime, item.name, signal)),
    );
    assetIds.push(...ids);
  }

  const rawDuration = Math.max(4, Math.min(30, Math.round(opts.duration || 5)));
  const duration = pickNearestNumber(rawDuration, cap?.allowedDurations);
  const requestedRatio = opts.aspectRatio?.trim();
  const aspectRatio =
    requestedRatio && requestedRatio !== 'auto'
      ? !cap?.allowedRatios?.length || cap.allowedRatios.includes(requestedRatio)
        ? requestedRatio
        : cap.allowedRatios[0]
      : undefined;
  const resolution = pickAllowedResolution(opts.resolution, cap?.resolutions);
  const logicalTaskId = opts.idempotencyKey
    ? createHash('sha256').update(`${opts.model}:${opts.idempotencyKey}`).digest('hex').slice(0, 36)
    : randomUUID();

  const body: Record<string, unknown> = {
    model_id: opts.model,
    prompt: opts.prompt || '',
    asset_ids: assetIds,
    logical_task_id: logicalTaskId,
    duration,
    ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
    ...(resolution ? { resolution } : {}),
  };

  await opts.beforeDispatch?.();
  const createRes = await fetch(`${baseUrl}/videos`, {
    method: 'POST',
    headers: compatHeaders(opts.apiKey, {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Idempotency-Key': logicalTaskId,
    }),
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  });
  const createRaw = createRes.headers.get('content-type')?.includes('json')
    ? await createRes.json().catch(() => null)
    : await createRes.text().catch(() => '');
  if (!createRes.ok) {
    throw new Error(
      `Video submission failed (HTTP ${createRes.status}): ${formatOnionCreateError(compatibleErrorDetail(createRaw, opts.apiKey))}`,
    );
  }
  const created = unwrapRelayVideoEnvelope(createRaw);
  const taskId = (
    created.logical_task_id ||
    (createRaw && typeof createRaw === 'object' ? String((createRaw as Record<string, unknown>).logical_task_id || '') : '') ||
    created.id ||
    created.task_id ||
    logicalTaskId
  ).trim();

  let useTaskListFallback = false;
  for (;;) {
    await delay(5000, undefined, { signal });
    let state: RelayVideoTaskPayload | undefined;
    try {
      if (!useTaskListFallback) {
        const pollRes = await fetch(`${baseUrl}/videos/${encodeURIComponent(taskId)}`, {
          method: 'GET',
          headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        });
        if (pollRes.status === 404 || pollRes.status === 405) {
          useTaskListFallback = true;
        } else if (pollRes.status === 502 || pollRes.status === 503 || pollRes.status === 504 || pollRes.status === 429) {
          continue;
        } else {
          const pollRaw = await pollRes.json().catch(() => null);
          if (!pollRes.ok) {
            throw new Error(
              `Video status query failed (HTTP ${pollRes.status}): ${compatibleErrorDetail(pollRaw, opts.apiKey)}`,
            );
          }
          state = unwrapRelayVideoEnvelope(pollRaw);
        }
      }
      if (useTaskListFallback) {
        const listRes = await fetch(`${baseUrl}/tasks`, {
          method: 'GET',
          headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        });
        if (listRes.status === 502 || listRes.status === 503 || listRes.status === 504 || listRes.status === 429) {
          continue;
        }
        const listRaw = (await listRes.json().catch(() => null)) as { data?: RelayVideoTaskPayload[] } | null;
        if (!listRes.ok) {
          throw new Error(
            `Video status query failed (HTTP ${listRes.status}): ${compatibleErrorDetail(listRaw, opts.apiKey)}`,
          );
        }
        const rows = Array.isArray(listRaw?.data) ? listRaw.data : [];
        state = rows.find((row) => row.id === taskId || row.logical_task_id === taskId);
      }
    } catch (err) {
      if (signal.aborted) throw err;
      continue;
    }

    if (!state) {
      await opts.onProgress?.('pending');
      continue;
    }
    const statusLower = (state.status || '').toLowerCase();
    if (
      statusLower === 'succeeded' ||
      statusLower === 'completed' ||
      statusLower === 'success' ||
      statusLower === 'succeed'
    ) {
      if (state.has_video === false) {
        await opts.onProgress?.('processing');
        continue;
      }
      const downloadId = (state.id || state.logical_task_id || taskId).trim();
      const contentTarget =
        typeof state.content_url === 'string' && state.content_url.trim()
          ? state.content_url.trim()
          : `${baseUrl}/videos/${encodeURIComponent(downloadId)}/content`;
      const buffer = await downloadRelayMediaWithAuth(contentTarget, baseUrl, opts.apiKey, signal);
      if (ffmpeg) {
        await validateMp4Buffer(buffer, ffmpeg, signal);
      }
      return { predictionId: downloadId, outputs: [{ buffer, mimeType: 'video/mp4' }] };
    }

    if (
      statusLower === 'failed' ||
      statusLower === 'error' ||
      statusLower === 'cancelled' ||
      statusLower === 'canceled' ||
      statusLower === 'expired'
    ) {
      const rawErr =
        state.error_message ||
        (typeof state.error === 'string' ? state.error : state.error?.message) ||
        state.detail ||
        state.message ||
        statusLower;
      throw new Error(`Video generation failed: ${formatOnionCreateError(rawErr)}`);
    }

    await opts.onProgress?.(state.status || 'running');
  }
}

export async function generateOpenAiRelayVideo(opts: ArkVideoOptions) {
  const providerId = opts.providerId ?? '';
  if (isOpenPixVideoRelay(providerId, opts.baseUrl)) {
    return generateOpenPixRelayVideo(opts);
  }
  if (isOnionCreateVideoRelay(providerId, opts.baseUrl)) {
    return generateOnionCreateRelayVideo(opts);
  }
  return generateGenericOpenAiRelayVideo(opts);
}

async function generateGenericOpenAiRelayVideo(opts: ArkVideoOptions) {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const timeout = AbortSignal.timeout(20 * 60_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  signal.throwIfAborted();

  const { ffmpeg } = await resolveMediaBinaries();
  const normalizedMode = opts.mode ? normalizeVideoMode(opts.mode) : undefined;
  const refs = opts.referenceImages ?? [];
  const useReferenceMode =
    normalizedMode === 'reference-to-video' ||
    refs.length > 0 ||
    Boolean(opts.video) ||
    Boolean(opts.audio);

  const resName = (opts.resolution || '720p').toLowerCase().endsWith('p')
    ? (opts.resolution || '720p').toLowerCase()
    : `${opts.resolution || '720'}p`;
  const seconds = String(Math.max(4, Math.min(15, Math.round(opts.duration || 5))));
  const size = computeRelayVideoSize(opts.aspectRatio, resName);

  const form = new FormData();
  form.append('model', opts.model);
  form.append('prompt', opts.prompt || '');
  form.append('seconds', seconds);
  form.append('size', size);

  if (useReferenceMode) {
    const allImages = [...(opts.image ? [opts.image] : []), ...refs.filter((r) => r !== opts.image)];
    if (allImages.length === 1 && !opts.video && !opts.audio) {
      const { blob, ext } = await relayMediaBlob(allImages[0]!, 'image/png', signal);
      form.append('input_reference', blob, `ref-1.${ext}`);
    } else {
      for (let i = 0; i < allImages.length; i++) {
        const { blob, ext } = await relayMediaBlob(allImages[i]!, 'image/png', signal);
        form.append('input_reference', blob, `ref-${i + 1}.${ext}`);
      }
    }
  } else {
    if (opts.image) {
      const { blob, ext } = await relayMediaBlob(opts.image, 'image/png', signal);
      form.append('input_reference', blob, `first.${ext}`);
    }
    if (opts.lastImage) {
      const { blob, ext } = await relayMediaBlob(opts.lastImage, 'image/png', signal);
      form.append('last_frame', blob, `last.${ext}`);
    }
  }

  if (opts.video) {
    const { blob, ext } = await relayMediaBlob(opts.video, 'video/mp4', signal);
    form.append('video[]', blob, `ref.${ext}`);
  }
  if (opts.audio) {
    const { blob, ext } = await relayMediaBlob(opts.audio, 'audio/mpeg', signal);
    form.append('audio[]', blob, `ref.${ext}`);
  }

  await opts.beforeDispatch?.();
  const createRes = await fetch(`${baseUrl}/videos`, {
    method: 'POST',
    headers: compatHeaders(opts.apiKey),
    body: form,
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  });
  const createRaw = createRes.headers.get('content-type')?.includes('json')
    ? await createRes.json().catch(() => null)
    : await createRes.text().catch(() => '');
  if (!createRes.ok) {
    throw new Error(
      `Video submission failed (HTTP ${createRes.status}): ${compatibleErrorDetail(createRaw, opts.apiKey)}`,
    );
  }
  const created = unwrapRelayVideoEnvelope(createRaw);
  const taskId = (created.id || created.task_id || '').trim();
  if (!taskId) throw new Error('Relay endpoint did not return a video task ID.');

  for (;;) {
    await delay(4000, undefined, { signal });
    let pollRes: Response;
    try {
      pollRes = await fetch(`${baseUrl}/videos/${encodeURIComponent(taskId)}`, {
        method: 'GET',
        headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      continue;
    }

    if (pollRes.status === 502 || pollRes.status === 503 || pollRes.status === 504) {
      continue;
    }
    const pollRaw = await pollRes.json().catch(() => null);
    if (!pollRes.ok) {
      throw new Error(
        `Video status query failed (HTTP ${pollRes.status}): ${compatibleErrorDetail(pollRaw, opts.apiKey)}`,
      );
    }
    const state = unwrapRelayVideoEnvelope(pollRaw);
    const mediaUrl = [
      state.video_url,
      state.result_url,
      state.url,
      state.content?.video_url,
      state.content?.url,
    ].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u));

    const statusLower = (state.status || '').toLowerCase();
    if (mediaUrl || statusLower === 'completed' || statusLower === 'succeeded' || statusLower === 'success') {
      const buffer = mediaUrl
        ? (await downloadMediaOutput(mediaUrl, { signal })).buffer
        : await downloadRelayMediaWithAuth(
            `${baseUrl}/videos/${encodeURIComponent(taskId)}/content`,
            baseUrl,
            opts.apiKey,
            signal,
          );
      if (ffmpeg) {
        await validateMp4Buffer(buffer, ffmpeg, signal);
      }
      return { predictionId: taskId, outputs: [{ buffer, mimeType: 'video/mp4' }] };
    }

    if (statusLower === 'failed' || statusLower === 'error' || statusLower === 'cancelled' || statusLower === 'expired') {
      const errDetail =
        typeof state.error === 'string'
          ? state.error
          : state.error?.message || state.message || state.msg || statusLower;
      throw new Error(`Video generation failed: ${errDetail}`);
    }

    await opts.onProgress?.(state.status || 'running');
  }
}

export async function generateCompatibleSpeech(opts: {
  baseUrl: string;
  apiKey?: string;
  model: ModelDescriptor;
  input: string;
  voice?: string;
  responseFormat?: string;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string }> {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const { model } = opts;
  if (isArkProvider(model.providerId, baseUrl) || model.available === false || !model.categories.includes('TEXT-TO-SPEECH')) {
    throw new Error(`Provider "${model.providerId}" does not support compatible TTS for "${model.id}".`);
  }
  const voice = opts.voice?.trim();
  const format = opts.responseFormat?.trim() || 'mp3';
  const res = await fetch(`${baseUrl}/audio/speech`, {
    method: 'POST',
    headers: compatHeaders(opts.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      model: model.id,
      input: opts.input,
      voice,
      response_format: format,
    }),
    signal: opts.signal ?? AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Compatible TTS failed (HTTP ${res.status}): ${errText.slice(0, 400)}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() || (format === 'wav' ? 'audio/wav' : 'audio/mpeg');
  return { buffer, mimeType };
}
