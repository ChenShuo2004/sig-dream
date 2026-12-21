import { existsSync } from 'node:fs';
import path from 'node:path';
import { readLocalEnvValues, resolveOpenTvConfigPath } from '../../server/config-path.ts';
import { OpenTvTracker } from '../../server/tracking.ts';

// Never forward free-form prerelease/build labels from a manifest or local file.
export function releaseVersion(value?: string) {
  return typeof value === 'string' && /^v?\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value) ? value.replace(/^v/, '') : undefined;
}

export function createDesktopTracker(appRoot: string, version: string, candidateHome?: string) {
  const env = { ...readLocalEnvValues(appRoot), ...process.env };
  // A recovered session can create the shared identity before the sidecar starts.
  // Use the same packaged first-touch marker search order as the sidecar.
  if (!env.OPENTV_INSTALL_ATTRIBUTION_FILE?.trim()) {
    env.OPENTV_INSTALL_ATTRIBUTION_FILE = [
      path.join(appRoot, 'shared', 'install-attribution.json'),
      path.join(path.dirname(appRoot), 'install-attribution.json'),
    ].find(file => existsSync(file));
  }
  return new OpenTvTracker({
    appVersion: releaseVersion(version) ?? 'unknown',
    configFilePath: resolveOpenTvConfigPath({ appRoot, candidateHome, env }),
    env,
    batchSize: 1,
  });
}
