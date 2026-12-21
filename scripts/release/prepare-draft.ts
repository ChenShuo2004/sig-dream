import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { partial, rollout } from './channel.ts';
import { assemble } from './assemble.ts';
import { sums, versionOf } from './manifest.ts';

type Run = {
  id: number; path: string; event: string; status: string; conclusion: string;
  head_branch?: string; head_sha: string; head_repository: { full_name: string };
};

export function candidateCommit(run: Run, repo: string, id: string) {
  if (String(run.id) !== id || run.head_repository.full_name !== repo ||
      run.path !== '.github/workflows/desktop-candidate.yml' || run.event !== 'workflow_dispatch' ||
      run.status !== 'completed' || run.conclusion !== 'success' || !/^[0-9a-f]{40}$/.test(run.head_sha)) {
    throw new Error('Expected a successful Desktop candidates run in this repository');
  }
  return run.head_sha;
}

type Job = { conclusion: string; steps: { name: string; conclusion: string }[] };

export function checkPublication(run: Run, jobs: Job[], workflowRef: string, dryRun: boolean) {
  if ((!dryRun && workflowRef !== 'refs/heads/main') || run.head_branch !== 'main') {
    throw new Error('CI publication requires a main candidate and must run from main');
  }
  // A successful candidate alone can be unsigned or skip notarization.
  const count = (name: string) => jobs.filter(job => job.conclusion === 'success' &&
    job.steps.some(step => step.name === name && step.conclusion === 'success')).length;
  if (count('Sign and notarize macOS app and DMG') !== 2 ||
      count('Verify NSIS installer and every installed Windows executable and DLL') !== 1) {
    throw new Error('CI publication requires both notarized Macs and verified Windows signing');
  }
}

if (import.meta.main) {
  const env = process.env;
  const percentage = rollout(env.STAGING_PERCENTAGE, env.MAC_PERCENTAGE, env.WINDOWS_PERCENTAGE);
  if (partial(percentage) && env.PUBLISH_AND_SYNC !== 'true') throw new Error('Staging requires publish_and_sync');
  const repo = env.GITHUB_REPOSITORY!;
  const id = env.CANDIDATE_RUN_ID!;
  const tag = env.RELEASE_TAG!;
  const version = versionOf(tag);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid candidate run ID');
  const api = (path: string) => execFileSync('gh', ['api', `repos/${repo}/${path}`], { encoding: 'utf8' });
  const run: Run = JSON.parse(api(`actions/runs/${id}`));
  const sha = candidateCommit(run, repo, id);
  if (env.PRERELEASE !== 'true' || env.PUBLISH_AND_SYNC === 'true') {
    const { jobs } = JSON.parse(api(`actions/runs/${id}/jobs?per_page=100`));
    checkPublication(run, jobs, env.GITHUB_REF!, env.DRY_RUN === 'true');
  }
  const pkg = JSON.parse(api(`contents/desktop/package.json?ref=${sha}`));
  if (JSON.parse(Buffer.from(pkg.content, 'base64').toString()).version !== version) {
    throw new Error(`Desktop version at ${sha} does not match ${tag}`);
  }

  const temp = env.RUNNER_TEMP!;
  const source = join(temp, 'candidates');
  const output = join(temp, 'assets');
  if (env.NOTES_PATH) {
    // Read only a blob from the checked-out revision, never a runner file or a symlink target.
    const notes = execFileSync('git', ['cat-file', 'blob', `HEAD:${env.NOTES_PATH}`]);
    writeFileSync(join(temp, 'notes.md'), notes);
  }
  execFileSync('gh', ['run', 'download', id, '--repo', repo, '--dir', source], { stdio: 'inherit' });
  await assemble(source, output, { tag, prerelease: env.PRERELEASE === 'true', dryRun: env.DRY_RUN === 'true' });
  const checksums = readFileSync(join(output, sums), 'utf8');
  const summary = [`### ${tag} from candidate ${id} at ${sha}`, '', '```', checksums.trim(), '```', '',
    'Keep all GitHub assets for installed clients.', ''].join('\n');
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `sha=${sha}\n`);
}
