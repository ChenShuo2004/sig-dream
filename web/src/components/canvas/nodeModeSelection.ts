import { atlasUpscaler } from '../../../../shared/atlas-upscaler.ts';
import {
  isModelAvailable,
  modelMatchesMediaMode,
  openDesignModelSupportsRequest,
  pickPreferredOpenDesignModel,
  reconcileNodeParamsForModel,
  selectMediaModel,
} from '../../../../shared/model-capabilities.ts';
import { DEFAULT_MODEL_BY_MODALITY } from '../../../../shared/model-defaults.ts';
import { getModelPresentation } from '../../../../shared/model-presentation.ts';
import {
  normalizeAudioMode,
  normalizeImageMode,
  normalizeVideoMode,
} from '../../../../shared/node-validation.ts';
import type {
  AccountStatus,
  CanvasNodeData,
  ModelDescriptor,
  NodeType,
  ProviderConfig,
} from '../../../../shared/types.ts';

export interface ResolveNodeModeSwitchInput {
  nodeType: NodeType;
  nodeData: CanvasNodeData;
  modeId: string;
  models: readonly ModelDescriptor[];
  providers: readonly ProviderConfig[];
  accountStatus: AccountStatus | null | undefined;
  defaultModels?: Partial<Record<'text' | 'image' | 'video' | 'audio', string>>;
}

const VIDEO_FALLBACK_MODEL_BY_MODE: Record<string, string> = {
  'text-to-video': 'minimax/h3-developer/text-to-video',
  'image-to-video': DEFAULT_MODEL_BY_MODALITY.video,
  'first-last-frame': 'black-forest-labs/flux-3/first-last-frame-to-video',
  'reference-to-video': 'minimax/h3-fast/reference-to-video',
  'video-extend': 'alibaba/happywan/video-extend',
  lipsync: 'veed/lipsync',
  upscale: 'atlascloud/video-upscaler',
};

const IMAGE_FALLBACK_MODEL_BY_MODE: Record<string, string> = {
  'text-to-image': DEFAULT_MODEL_BY_MODALITY.image,
  'image-to-image': 'google/nano-banana-3/edit',
  upscale: 'atlascloud/image-upscaler',
};

function hasAtlasCloudApiKey(providers: readonly ProviderConfig[]): boolean {
  return providers.some(
    (p) => p.kind === 'atlascloud' && p.enabled && Boolean(p.hasApiKey || p.apiKey?.trim()),
  );
}

export function findCurrentModelForNode(
  modality: 'image' | 'video' | 'audio',
  nodeData: Pick<CanvasNodeData, 'model' | 'providerId'>,
  models: readonly ModelDescriptor[],
): ModelDescriptor | undefined {
  const modelId = nodeData.model?.trim();
  if (!modelId) return undefined;
  const modalityModels = models.filter((m) => m.modality === modality);
  const lowerId = modelId.toLowerCase();
  const matches = (m: ModelDescriptor) =>
    m.id === modelId || Boolean(m.aliases?.some((a) => a.toLowerCase() === lowerId));

  if (nodeData.providerId) {
    const scoped = modalityModels.find((m) => m.providerId === nodeData.providerId && matches(m));
    if (scoped) return scoped;
  }
  return modalityModels.find(matches);
}

export function modelSupportsMode(
  model: ModelDescriptor,
  modality: 'image' | 'video' | 'audio',
  normalizedMode: string,
): boolean {
  if (modality === 'image' || modality === 'video') {
    if (atlasUpscaler(model)) return normalizedMode === 'upscale';
    if (model.providerKind === 'opendesign-account') {
      return openDesignModelSupportsRequest(model, modality, { mode: normalizedMode });
    }
    return modelMatchesMediaMode(model, modality, normalizedMode);
  }
  return modelMatchesMediaMode(model, 'audio', normalizedMode);
}

export function isModelReadyForCurrentAccount(
  model: ModelDescriptor,
  providers: readonly ProviderConfig[],
  accountStatus: AccountStatus | null | undefined,
): boolean {
  if (!isModelAvailable(model)) return false;
  if (accountStatus?.signedIn && !hasAtlasCloudApiKey(providers) && model.providerKind === 'atlascloud') {
    return false;
  }
  return true;
}

export function resolveNodeModeSwitchPatch({
  nodeType,
  nodeData,
  modeId,
  models,
  providers,
  accountStatus,
  defaultModels,
}: ResolveNodeModeSwitchInput): Partial<CanvasNodeData> {
  if (nodeType === 'audio') {
    const targetMode = normalizeAudioMode(modeId);
    const audioTrackKind: CanvasNodeData['audioTrackKind'] =
      targetMode === 'text-to-sfx'
        ? 'sfx'
        : targetMode === 'text-to-music'
          ? 'bgm'
          : 'voiceover';
    const patch: Partial<CanvasNodeData> = { mode: targetMode, audioTrackKind };

    const currentModel = findCurrentModelForNode('audio', nodeData, models);
    let targetModel =
      currentModel &&
      isModelReadyForCurrentAccount(currentModel, providers, accountStatus) &&
      modelSupportsMode(currentModel, 'audio', targetMode)
        ? currentModel
        : undefined;

    if (!targetModel) {
      const matching = models.filter(
        (m) => m.modality === 'audio' && modelSupportsMode(m, 'audio', targetMode),
      );
      const picked = selectMediaModel(
        matching,
        [...providers],
        accountStatus?.signedIn,
        'audio',
        defaultModels?.audio,
        targetMode,
      );
      patch.model = picked?.id;
      patch.providerId = picked?.providerId;
      targetModel = picked;
    }

    if (targetMode !== 'text-to-speech' || !targetModel) {
      patch.voiceId = undefined;
      patch.speakerVoice = undefined;
    } else {
      Object.assign(
        patch,
        reconcileNodeParamsForModel('audio', { ...nodeData, ...patch }, targetModel),
      );
    }

    return patch;
  }

  if (nodeType === 'image' || nodeType === 'video') {
    const modality = nodeType;
    const targetMode =
      nodeType === 'image' ? normalizeImageMode(modeId) : normalizeVideoMode(modeId);
    const patch: Partial<CanvasNodeData> = { mode: targetMode };

    const currentModel = findCurrentModelForNode(modality, nodeData, models);
    const modalityModels = models.filter((m) => m.modality === modality);
    const atlasHasKey = hasAtlasCloudApiKey(providers);
    const odEnabled = Boolean(
      accountStatus?.signedIn &&
        providers.some((p) => p.kind === 'opendesign-account' && p.enabled),
    );
    const preferOpenDesign =
      odEnabled && (!atlasHasKey || currentModel?.providerKind === 'opendesign-account');

    let targetModel =
      currentModel &&
      isModelReadyForCurrentAccount(currentModel, providers, accountStatus) &&
      modelSupportsMode(currentModel, modality, targetMode)
        ? currentModel
        : undefined;

    if (!targetModel) {
      let picked: ModelDescriptor | undefined;
      if (preferOpenDesign) {
        picked = pickPreferredOpenDesignModel(
          modality,
          modalityModels.filter((m) => m.providerKind === 'opendesign-account'),
          {
            mode: targetMode,
            preferredModelId: defaultModels?.[modality],
          },
        );
      }
      if (!picked) {
        const modeMatching = modalityModels.filter((m) =>
          modelSupportsMode(m, modality, targetMode),
        );
        picked = selectMediaModel(
          modeMatching,
          [...providers],
          accountStatus?.signedIn,
          modality,
          defaultModels?.[modality],
          targetMode,
        );
      }

      if (picked) {
        patch.model = picked.id;
        patch.providerId = picked.providerId;
        targetModel = picked;
      } else {
        const fallbackId =
          nodeType === 'video'
            ? VIDEO_FALLBACK_MODEL_BY_MODE[targetMode]
            : IMAGE_FALLBACK_MODEL_BY_MODE[targetMode];
        if (fallbackId) {
          patch.model = fallbackId;
          patch.providerId = 'atlascloud';
          targetModel = modalityModels.find((m) => m.id === fallbackId);
        }
      }
    }

    if (targetModel) {
      Object.assign(
        patch,
        reconcileNodeParamsForModel(nodeType, { ...nodeData, ...patch }, targetModel),
      );
      if (nodeType === 'video') {
        const audioCap = getModelPresentation(targetModel).audioCapability;
        if (audioCap === 'always-on') {
          patch.generateAudio = true;
        } else if (audioCap === 'unsupported') {
          patch.generateAudio = false;
        }
      }
    }

    return patch;
  }

  return { mode: modeId };
}
