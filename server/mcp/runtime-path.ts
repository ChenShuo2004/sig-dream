import os from 'node:os';
import path from 'node:path';
import { desktopEnvironment } from '../../shared/api-environment.ts';

export function resolveOpenTvHome(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.OPENTV_HOME?.trim();
  return path.resolve(custom || path.join(os.homedir(), '.opentv'));
}

export function resolveRuntimeStatePath(env: NodeJS.ProcessEnv = process.env): string {
  // Both the packaged sidecar and stdio MCP have the same compile-time channel.
  if (desktopEnvironment?.candidate) return path.join(desktopEnvironment.candidate.home, 'runtime.json');
  // A prod-only binary can also be built for the test updater feed.
  if (desktopEnvironment?.testChannel) return path.join(os.homedir(), '.opentv', 'desktop-candidate', 'prod', 'runtime.json');
  const override = env.OPENTV_RUNTIME_PATH?.trim();
  if (override) return path.resolve(override);
  return path.join(resolveOpenTvHome(env), 'runtime.json');
}
