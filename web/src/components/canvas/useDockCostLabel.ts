import { useEffect, useState } from 'react';
import { computeEstimatedCostUsd, isLiteModelId, quoteModelGenerationCostUsd } from '@shared/model-presets';
import { isLocalCodingAgentModel } from '@shared/local-agent-models';
import { normalizeImageMode, resolveCanvasVideoMode } from '@shared/node-validation';
import type { CanvasDocument, CanvasNode, ModelDescriptor } from '@shared/types';
import { apiFetch } from '@/api/transport';
import { useAppStore } from '@/store/useAppStore';
import { canQuoteAudioModel } from './nodeModelAvailability';

function estimateBody(node: CanvasNode, model: ModelDescriptor, canvas?: CanvasDocument, projectRatio?: string) {
  if (model.priceUnit || isLiteModelId(model.id)) return;
  const { resolution, durationSec, generateAudio, aspectRatio, mode, inputAssets } = node.data;
  if (!resolution) return;
  const hasMedia = inputAssets?.length || canvas?.edges.some(edge => edge.target === node.id &&
    canvas.nodes.some(source => source.id === edge.source && ['image', 'video', 'stage3d', 'editor'].includes(source.type)));
  if (hasMedia && !(node.type === 'video' && mode === 'text-to-video')) return;
  const spec = { model: model.id, resolution, aspectRatio: aspectRatio ?? projectRatio ?? '9:16' };
  if (node.type === 'video' && durationSec && resolveCanvasVideoMode(canvas, node) === 'text-to-video') {
    return JSON.stringify({ ...spec, duration: durationSec, generateAudio: generateAudio ?? false });
  }
  if (node.type === 'image' && normalizeImageMode(mode, model.id) === 'text-to-image') return JSON.stringify(spec);
}

function useMediaEstimate(node: CanvasNode, model: ModelDescriptor | undefined, canvas?: CanvasDocument) {
  const scope = useAppStore(state => state.accountStatus?.accountScope);
  const ratio = useAppStore(state => state.getActiveProject()?.aspectRatio);
  const body = model && estimateBody(node, model, canvas, ratio);
  const [quote, setQuote] = useState<{ scope: string; body: string; costUsd: number }>();
  useEffect(() => {
    setQuote(undefined);
    if (!scope || !body) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiFetch('/models/estimate', {
          method: 'POST', body, signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'X-OpenTV-Account-Scope': scope },
        });
        if (response.status !== 200) return;
        const { costUsd } = await response.json();
        if (!controller.signal.aborted && Number.isFinite(costUsd) && costUsd > 0) setQuote({ scope, body, costUsd });
      } catch {
        if (!controller.signal.aborted) setQuote(undefined);
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [scope, body]);
  return quote && quote.scope === scope && quote.body === body ? quote.costUsd : undefined;
}

interface DockQuote {
  node: CanvasNode;
  canvas?: CanvasDocument;
  models: ModelDescriptor[];
  modelId?: string;
  model?: ModelDescriptor;
  promptLength: number;
  blocked: boolean;
  catalogReady: boolean;
  atlasHasApiKey: boolean;
}

const CNY_PER_USD = 7.25;

export function formatCostDisplay(costUsd: number, isZh: boolean, prefix = '~'): string {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return '';
  const usdStr = `$${costUsd < 0.001 ? Number(costUsd.toPrecision(3)) : costUsd.toFixed(3)}`;
  if (!isZh) return `${prefix}${usdStr}`;
  const cny = costUsd * CNY_PER_USD;
  const cnyStr = `¥${cny < 0.01 ? cny.toFixed(3) : cny.toFixed(2)}`;
  return `${prefix === '~' ? '预估 ' : ''}${cnyStr} (${usdStr})`;
}

export function useDockCostEstimate({
  node, canvas, models, modelId, model, promptLength, blocked, catalogReady, atlasHasApiKey,
}: DockQuote): number {
  const cloud = model?.providerKind === 'opendesign-account' || (!model && modelId?.startsWith('opendesign:'));
  const lite = isLiteModelId(modelId ?? '');
  const media = node.type === 'image' || node.type === 'video';
  const online = useMediaEstimate(node, media && cloud && !blocked && catalogReady && !lite ? model : undefined, canvas);
  if (blocked || node.type === 'editor') return 0;
  if (isLocalCodingAgentModel(modelId, model?.providerId)) return 0;
  const audio = node.type === 'audio';
  if (audio && (!promptLength || !model || !canQuoteAudioModel(node.data, model, models))) return 0;
  if (media && !atlasHasApiKey && (!model || model.providerKind === 'atlascloud')) return 0;
  if ((cloud && (!catalogReady || !model)) || (lite && model && !isLiteModelId(model.id))) return 0;
  const { durationSec, resolution, batchCount } = node.data;
  const count = Math.max(1, Math.min(4, Math.round(batchCount ?? 1)));
  const unitCost = model
    ? online ?? quoteModelGenerationCostUsd(model, { durationSec, resolution, charCount: promptLength })
    : modelId && computeEstimatedCostUsd(modelId, { durationSec });
  return unitCost ? unitCost * count : 0;
}

export function useDockCostLabel(quote: DockQuote & { isZh?: boolean }) {
  const cost = useDockCostEstimate(quote);
  if (!cost) return '';
  return formatCostDisplay(cost, quote.isZh ?? true, '~');
}
