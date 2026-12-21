import type { LocalAgentInfo } from './types.ts';

const supported = new Set(['codex', 'claude', 'agy', 'hermes', 'dsh']);

export function normalizeAgentId(value?: string): string {
  const id = value?.trim();
  if (id === 'deepseek-harness') return 'dsh';
  if (id === 'antigravity') return 'agy';
  return !id || id === 'builtin' ? 'opentv-native' : id;
}

export function defaultAgentId(value?: string): string {
  const id = normalizeAgentId(value);
  return supported.has(id) ? id : 'opentv-native';
}

export function selectableAgents(agents: LocalAgentInfo[]) {
  return agents.filter(agent => !agent.isCustom && supported.has(agent.id));
}

export function selectCliModels(agent?: Pick<LocalAgentInfo, 'models'>, selected?: string, preferred?: string) {
  const ids = agent?.models ?? [];
  const selectedModelId = [selected, preferred].find(id => id && ids.includes(id)) ?? ids[0] ?? '';
  return {
    textModels: ids.map(id => ({ id, displayName: id })),
    selectedModelId,
  };
}
