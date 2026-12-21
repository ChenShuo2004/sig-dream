import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { channelOf, platforms, releaseTag, type Manifest } from './manifest.ts';
import { compareVersions } from '../../shared/desktop-version.ts';
export { compareVersions };

export type Rollout = number | { mac: number; windows: number };

export function rollout(input?: string, mac?: string, windows?: string): Rollout | undefined {
  if (!mac && !windows) return stagingPercentage(input);
  if (input || !mac || !windows) throw new Error('Supply both OS percentages or one common percentage');
  const perOS = (value: string) => value === '0' ? 0 : stagingPercentage(value)!;
  return { mac: perOS(mac), windows: perOS(windows) };
}

export function partial(value?: Rollout) {
  return typeof value === 'object' ? value.mac < 100 || value.windows < 100 : value !== undefined && value < 100;
}

export function setFloor(manifest: Manifest, value?: string) {
  if (!value) return;
  if (value === 'clear') {
    delete manifest.minVersion;
    return;
  }
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*)?$/.test(value) ||
      value.length > 64 || compareVersions(value, manifest.version) > 0) {
    throw new Error('min_version must be a valid version at or below the promoted release');
  }
  manifest.minVersion = value;
}

export function isLatestRelease(manifest: Manifest, releases: { tag_name: string; prerelease: boolean; draft: boolean }[]) {
  return !releases.some(release => !release.draft && releaseTag.test(release.tag_name) &&
    channelOf(release) === manifest.channel && compareVersions(release.tag_name, manifest.version) > 0);
}

export function stagingPercentage(input = '') {
  if (!input) return undefined;
  if (!/^(?:[1-9]\d?|100)$/.test(input)) throw new Error('staging_percentage must be an integer from 1 to 100');
  return Number(input);
}

export function channelFeed(source: string, manifest: Manifest, percentage?: number) {
  const doc = parseDocument(source);
  const files = doc.get('files');
  if (doc.errors.length || !isSeq(files) || !files.items.length) throw new Error('Invalid updater YAML');
  if (doc.get('version') !== manifest.version || doc.has('stagingPercentage') || doc.has('minVersion') || doc.has('packages')) {
    throw new Error('Invalid version or policy in versioned updater feed');
  }
  const fields = [doc.get('path', true), ...files.items.map(item => isMap(item) && item.get('url', true))];
  // Insert into the original scalars so indentation, quoting, checksums and
  // release notes survive byte-for-byte, even for merged multi-arch feeds.
  const offsets = fields.map(field => {
    if (!isScalar(field) || !field.range || !manifest.files.some(f => f.name === field.value) ||
        !['PLAIN', 'QUOTE_SINGLE', 'QUOTE_DOUBLE'].includes(field.type ?? '')) {
      throw new Error('Updater path or url must name a verified release asset');
    }
    return field.range[0] + (field.type === 'PLAIN' ? 0 : 1);
  });
  for (const at of offsets.sort((a, b) => b - a)) {
    source = source.slice(0, at) + manifest.version + '/' + source.slice(at);
  }
  // Omit the field for full coverage. The updater uses a strict < comparison.
  if (percentage === 100) percentage = undefined;
  if (percentage !== undefined || manifest.minVersion) {
    if (!isMap(doc.contents) || doc.contents.flow || !doc.contents.range) throw new Error('Expected a block updater feed');
    const at = doc.contents.range[0];
    const stage = percentage === undefined ? '' : 'stagingPercentage: ' + (percentage === 0 ? 0 : stagingPercentage(String(percentage))) + '\n';
    const floor = manifest.minVersion ? 'minVersion: ' + JSON.stringify(manifest.minVersion) + '\n' : '';
    return source.slice(0, at) + stage + floor + source.slice(at);
  }
  return source;
}

export function channelObjects(manifest: Manifest, files: string, percentage?: Rollout) {
  const root = `opentv/desktop/${manifest.channel}`;
  const copies = platforms.flatMap(platform => {
    const file = manifest.files.find(f => f.platform === platform.id);
    if (!file) return [];
    const names = [`OpenDesign-TV${platform.suffix}`];
    // Older READMEs linked directly to these three unversioned stable downloads.
    if (manifest.channel === 'stable' && ['mac-arm64', 'mac-x64', 'win-x64'].includes(platform.id)) {
      names.push(`OpenTV${platform.suffix}`);
    }
    return names.map(name => ({
      source: new URL(file.url).pathname.slice(1),
      key: `${root}/latest/${name}`,
      headers: {
        contentType: 'application/octet-stream',
        cacheControl: 'max-age=300',
        contentDisposition: `attachment; filename="${file.name}"`,
      },
    }));
  });
  const feeds = ['latest-mac.yml', 'latest.yml'].flatMap(name => {
    if (!manifest.files.some(f => f.name === name)) {
      // Older test releases shipped installers only.
      if (manifest.channel === 'test') return [];
      throw new Error(`Missing updater feed: ${name}`);
    }
    return [{
      name, key: `${root}/${name}`,
      body: channelFeed(readFileSync(join(files, name), 'utf8'), manifest,
        typeof percentage === 'object' ? (name === 'latest.yml' ? percentage.windows : percentage.mac) : percentage),
      headers: { contentType: 'application/yaml', cacheControl: 'no-cache' },
    }];
  });
  if (percentage !== undefined && feeds.length !== 2) throw new Error('Staged rollouts require both updater feeds');
  return { copies, feeds };
}
