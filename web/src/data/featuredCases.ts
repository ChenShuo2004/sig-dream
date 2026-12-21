import type { AspectRatio, CanvasEdge, CanvasNode, ProjectMetadata, TemplateBeat } from '@shared/types';

export type FeaturedCategory =
  | 'recommended'
  | 'short-drama'
  | 'comic-drama'
  | 'pet-ip'
  | 'game-ad'
  | 'commercial'
  | 'mv'
  | 'workflow';

export const FEATURED_CATEGORIES = [
  { id: 'recommended', zh: '全部工作流', en: 'All Workflows' },
  { id: 'short-drama', zh: '竖屏短剧', en: 'Short Drama' },
  { id: 'comic-drama', zh: '多镜叙事', en: 'Multi-Shot' },
  { id: 'commercial', zh: '数字人/电商', en: 'Presenter & Ads' },
  { id: 'workflow', zh: '评测与管线', en: 'Pipelines' },
] as const;

export function remixMetaLine(zh: boolean, category: FeaturedCategory, ratio: string, duration?: string) {
  const label = FEATURED_CATEGORIES.find((item) => item.id === category);
  return [zh ? '标准管线' : 'Pipeline', zh ? label?.zh : label?.en, ratio, duration].filter(Boolean).join(' · ');
}

export interface FeaturedCanvasCase {
  id: string;
  serverTemplateId?: string;
  remakeSampleId?: string;
  route?: string;
  coverUrl?: string;
  sample?: { poster: string; video: string };
  category: Exclude<FeaturedCategory, 'recommended'>;
  kind: ProjectMetadata['kind'];
  aspectRatio: AspectRatio;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  badgeZh: string;
  badgeEn: string;
  nodeCount: number;
  estCost: string;
  posterGradient: string;
  posterAccent: string;
  posterTagZh: string;
  posterTagEn: string;
  coverImage?: string;
  coverPosition?: string;
  durationLabel?: string;
  episodesLabel?: string;
  sourceUrl?: string;
  creationPrompt?: string;
  models?: string[];
  beats?: TemplateBeat[];
  workflowMode?: 'canvas' | 'agent-remix';
  nodes?: CanvasNode[];
  hasBundle?: boolean;
  tags?: string[];
  author?: string;
  featured?: boolean;
  isOfficial?: boolean;
  buildGraph?: () => { nodes: CanvasNode[]; edges: CanvasEdge[] };
}

export const FEATURED_CANVAS_CASES: FeaturedCanvasCase[] = [
  {
    id: 'sig-short-drama-9x16',
    serverTemplateId: 'tpl-short-drama-9x16',
    category: 'short-drama',
    kind: 'short-drama',
    aspectRatio: '9:16',
    titleZh: '9:16 竖屏短剧 · 剧本拆镜与成片管线',
    titleEn: '9:16 Vertical Short Drama Pipeline',
    subtitleZh: '剧本大纲 → 导演分镜 → 角色/关键帧 → 动态视频 → 配音合片',
    subtitleEn: 'Premise → Director → Keyframe → Video → TTS → Editor',
    badgeZh: '核心管线',
    badgeEn: 'Core',
    nodeCount: 6,
    estCost: 'Local BYOK',
    durationLabel: '9:16',
    posterGradient: 'linear-gradient(135deg, #111827 0%, #1e293b 52%, #0f172a 100%)',
    posterAccent: '#38bdf8',
    posterTagZh: '竖屏短剧',
    posterTagEn: '9:16 Drama',
    workflowMode: 'canvas',
    featured: true,
    isOfficial: true,
  },
  {
    id: 'sig-multi-shot-16x9',
    serverTemplateId: 'tpl-comic-changan-16x9',
    category: 'comic-drama',
    kind: 'comic-drama',
    aspectRatio: '16:9',
    titleZh: '16:9 电影级双镜连贯叙事管线',
    titleEn: '16:9 Multi-Shot Narrative Pipeline',
    subtitleZh: '分场剧本 → 双镜并行关键帧 → 连贯运镜视频 → 旁白剪辑合成',
    subtitleEn: 'Script → Dual Keyframes → Motion Clips → Narration Cut',
    badgeZh: '多镜连贯',
    badgeEn: 'Multi-Shot',
    nodeCount: 7,
    estCost: 'Local BYOK',
    durationLabel: '16:9',
    posterGradient: 'linear-gradient(135deg, #18181b 0%, #27272a 50%, #09090b 100%)',
    posterAccent: '#a78bfa',
    posterTagZh: '横屏叙事',
    posterTagEn: '16:9 Story',
    workflowMode: 'canvas',
    featured: true,
    isOfficial: true,
  },
  {
    id: 'sig-digital-human-lipsync',
    serverTemplateId: 'tpl-digital-human-lipsync',
    category: 'commercial',
    kind: 'video',
    aspectRatio: '9:16',
    titleZh: '数字人口播与精准口型同步管线',
    titleEn: 'Presenter & Lip-Sync Pipeline',
    subtitleZh: '主讲人形象定妆 → 基础动态底片 → 配音生成 → 口型同步成片',
    subtitleEn: 'Portrait → Base Video → Speech TTS → Lip-Sync Export',
    badgeZh: '口播带货',
    badgeEn: 'Lip-Sync',
    nodeCount: 5,
    estCost: 'Local BYOK',
    durationLabel: '9:16',
    posterGradient: 'linear-gradient(135deg, #14221d 0%, #1d352d 52%, #0c1713 100%)',
    posterAccent: '#34d399',
    posterTagZh: '数字人口播',
    posterTagEn: 'Presenter',
    workflowMode: 'canvas',
    featured: true,
    isOfficial: true,
  },
  {
    id: 'sig-ab-model-compare',
    serverTemplateId: 'tpl-ab-compare-h3-happywan',
    category: 'workflow',
    kind: 'video',
    aspectRatio: '16:9',
    titleZh: '同镜多模型画质与动态 A/B 对比管线',
    titleEn: 'Same-Shot Multi-Model A/B Comparison',
    subtitleZh: '同一首帧与导演提示词，并行驱动双视频模型同台对比出片效果',
    subtitleEn: 'Shared keyframe & prompt driving two video models side-by-side',
    badgeZh: '模型评测',
    badgeEn: 'A/B Test',
    nodeCount: 4,
    estCost: 'Local BYOK',
    durationLabel: '16:9',
    posterGradient: 'linear-gradient(135deg, #231815 0%, #38251e 50%, #140e0c 100%)',
    posterAccent: '#fb923c',
    posterTagZh: '双模对比',
    posterTagEn: 'A/B Compare',
    workflowMode: 'canvas',
    featured: true,
    isOfficial: true,
  },
];
