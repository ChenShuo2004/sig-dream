import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { channelObjects, isLatestRelease, partial, rollout, setFloor } from './channel.ts';
import { checkInstalledClients } from './compatibility.ts';
import { buildCard, send } from './feishu-release-card.ts';
import { completeRelease, moveLatest, promotionTarget, rollbackTag, updateNotes, type Release } from './github.ts';
import { inspectRelease, versionOf, type Manifest } from './manifest.ts';
import { updatePointers } from './pointers.ts';
import { latestKey, publish, r2Store } from './r2.ts';

const env = process.env;
const dir = join(env.RUNNER_TEMP!, 'opentv-release');
const files = join(dir, 'files');
const latest = join(dir, 'latest.json');
const snapshot = join(dir, 'github.json');
const card = join(dir, 'card.json');
const dryRun = env.DRY_RUN !== 'false';
const percentage = rollout(env.STAGING_PERCENTAGE, env.MAC_PERCENTAGE, env.WINDOWS_PERCENTAGE);
const staged = partial(percentage);
if (env.MIN_VERSION && staged) throw new Error('Set min_version only at full rollout');

const repo = 'nexu-io/opendesign-tv';

function listReleases() {
  const releases = execFileSync('gh', [
    'api', '--paginate', `repos/${repo}/releases?per_page=100`, '--jq', '.[] | {tag_name, prerelease, draft}',
  ], { encoding: 'utf8' });
  return releases.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function promoted(release: Release) {
  if (!staged && !release.prerelease) moveLatest(release);
  appendFileSync(env.GITHUB_OUTPUT!, 'synced=true\nfull=' + !staged + '\n');
}

function summary(message: string) {
  console.log(message);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, message + '\n\n');
}

function json(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n';
}

function showPlan(manifest: Manifest, { copies, feeds }: ReturnType<typeof channelObjects>, feedsOnly: boolean) {
  if (!feedsOnly) {
    summary(`### After public HEAD checks\n\n- ${latestKey(manifest)}\n` +
      copies.map(c => `- Copy ${c.source} → ${c.key} (${c.headers.cacheControl}, ${c.headers.contentDisposition})`).join('\n'));
  }
  for (const feed of feeds) {
    summary(`#### ${feed.key} (${feed.headers.cacheControl})\n\n~~~yaml\n${feed.body}\n~~~`);
  }
}

switch (process.argv[2]) {
  case 'pointers': {
    const feedsOnly = env.FEEDS_ONLY === 'true';
    if (!dryRun && (!env.BUCKET || !env.ENDPOINT || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY)) {
      throw new Error('Missing R2 configuration for pointer change');
    }
    let target: Release | undefined;
    const { manifest, objects, previous } = await updatePointers(dir, {
      channel: env.POINTER_CHANNEL!, tag: env.RELEASE_TAG, rollbackTo: env.ROLLBACK_TO,
      origin: env.PUBLIC_ORIGIN || undefined, feedsOnly, percentage,
      fromVersion: env.FROM_VERSION, minVersion: env.MIN_VERSION,
      rollbackTag: dryRun ? undefined : version => rollbackTag(version, listReleases()),
      preflight(candidate) {
        if (!dryRun) target = promotionTarget(candidate.tag, candidate.channel, staged);
      },
    }, dryRun ? undefined : r2Store(env.BUCKET!, env.ENDPOINT!));
    summary(`### ${dryRun ? 'Preview' : 'Updated'} ${manifest.channel} ${feedsOnly ? 'feeds' : 'rollback'} · ${previous} → ${manifest.version}`);
    if (target) {
      writeFileSync(snapshot, json(target));
      if (!feedsOnly) writeFileSync(join(dir, 'rollback-from'), previous);
      promoted(target);
    }
    showPlan(manifest, objects, staged);
    if (!feedsOnly) summary('Rollback prevents further upgrades. Already updated clients need a higher fixed version.');
    if (dryRun) summary('Dry run — R2 writes and Feishu delivery skipped.');
    break;
  }
  case 'prepare': {
    const tag = env.RELEASE_TAG!;
    versionOf(tag);
    const release: Release = JSON.parse(execFileSync('gh', ['api', `repos/${repo}/releases/tags/${tag}`], { encoding: 'utf8' }));
    if (release.tag_name !== tag) throw new Error('Release tag mismatch');
    inspectRelease(release, env.PUBLIC_ORIGIN || undefined);
    execFileSync('gh', ['release', 'download', tag, '--repo', repo, '--dir', files], { stdio: 'inherit' });
    const manifest = await completeRelease(release, files, env.PUBLIC_ORIGIN || undefined);
    setFloor(manifest, env.MIN_VERSION);
    writeFileSync(snapshot, json(release));
    writeFileSync(latest, json(manifest));
    summary(`### Verified ${tag} · R2 plan\n\n${manifest.files.map(f => `- ${f.url} (${f.size} bytes)`).join('\n')}`);
    const recovered = manifest.files.filter(f => !release.assets.some(a => a.name === f.name));
    if (recovered.length) summary('Recovered from R2: ' + recovered.map(f => f.name).join(', '));
    const latestRelease = isLatestRelease(manifest, listReleases());
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `latest_release=${latestRelease}\n`);
    if (latestRelease) {
      const { copies, feeds } = channelObjects(manifest, files, percentage);
      if (manifest.channel === 'stable' && manifest.version !== '0.1.0') checkInstalledClients(manifest, files);
      if (staged) promotionTarget(tag, manifest.channel, true);
      showPlan(manifest, { copies, feeds }, staged);
    } else {
      summary('Skipping channel pointers because GitHub has a newer release.');
    }
    summary('Keep every GitHub asset for existing clients.');
    if (dryRun) summary('Dry run — GitHub changes, R2 writes and Feishu delivery skipped.');
    break;
  }
  case 'upload': {
    if (dryRun) throw new Error('Upload disabled in dry run');
    const { BUCKET, ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY } = env;
    if (!BUCKET || !ENDPOINT || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
      if (env.REQUIRE_SYNC === 'true') {
        throw new Error('Missing R2 configuration for automatic sync. Fix it and retry release-sync.yml for this tag.');
      }
      summary('R2 skipped — missing CLOUDFLARE_R2_RELEASES_AK/SK credentials or CLOUDFLARE_R2_RELEASES_BUCKET/URL configuration. Using GitHub downloads.');
      break;
    }
    if (!['true', 'false'].includes(env.LATEST_RELEASE ?? '')) throw new Error('Missing latest release check');
    const manifest: Manifest = JSON.parse(readFileSync(latest, 'utf8'));
    const release: Release = JSON.parse(readFileSync(snapshot, 'utf8'));
    const status = await publish(manifest, dir, r2Store(BUCKET, ENDPOINT), env.LATEST_RELEASE === 'true', percentage, env.MIN_VERSION);
    summary(`R2 synchronized. ${status}.`);
    if (status.startsWith('Kept')) appendFileSync(env.GITHUB_OUTPUT!, 'synced=true\nfull=false\n');
    else promoted(release);
    break;
  }
  case 'notes': {
    if (dryRun || env.SYNCED !== 'true' || env.POINTERS_ONLY === 'true') {
      throw new Error('GitHub notes require a successful full sync');
    }
    updateNotes(JSON.parse(readFileSync(snapshot, 'utf8')), JSON.parse(readFileSync(latest, 'utf8')));
    summary('GitHub installer checksums and assets are up to date.');
    break;
  }
  case 'card': {
    const manifest: Manifest = JSON.parse(readFileSync(latest, 'utf8'));
    const release: Release = JSON.parse(readFileSync(snapshot, 'utf8'));
    const payload = json(buildCard(manifest, env.SYNCED === 'true', release.body, env.ROLLBACK_TO ? readFileSync(join(dir, 'rollback-from'), 'utf8') : undefined));
    writeFileSync(card, payload);
    summary('### Feishu card\n\n```json\n' + payload + '```');
    break;
  }
  case 'notify': {
    if (dryRun || staged || env.FULL !== 'true' || env.NOTIFY_ENABLED !== 'true' || !env.WEBHOOK) {
      summary('Feishu delivery skipped — dry run, notifications disabled or webhook missing.');
      break;
    }
    await send(JSON.parse(readFileSync(card, 'utf8')), env.WEBHOOK, env.SIGNING_SECRET);
    summary('Feishu card sent.');
    break;
  }
  default: throw new Error('Expected pointers, prepare, upload, notes, card or notify');
}
