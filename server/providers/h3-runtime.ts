import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { REPO_ROOT } from '../paths.ts';

export const bundledH3 = path.join(REPO_ROOT, 'h3', 'h3');
export const hasBundledH3 = () => process.platform === 'darwin' && existsSync(bundledH3);

export async function verifyBundledH3(signal?: AbortSignal) {
  const run = promisify(execFile);
  const options = { timeout: 10_000, signal };
  const { stderr } = await run('/usr/bin/codesign', ['-dv', '--verbose=4', process.execPath], options);
  const team = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(stderr)?.[1];
  if (!team && stderr.includes('Signature=adhoc') &&
      REPO_ROOT === '/Applications/sig-dream.app/Contents/Resources/app-server' &&
      process.execPath.startsWith('/Applications/sig-dream.app/Contents/')) {
    // Local sig-dream builds seal the helper and shader in the app signature.
    await run('/usr/bin/codesign', ['--verify', '--strict', '--deep', '-R',
      '=identifier "com.chenshuo.sigdream"', '/Applications/sig-dream.app'], options);
    await run('/usr/bin/codesign', ['--verify', '--strict', bundledH3], options);
    return;
  }
  if (!team) throw new Error('A signed OpenDesign TV build is required for bundled h3.c');
  await run('/usr/bin/codesign', ['--verify', '--strict', '-R',
    `=anchor apple generic and certificate leaf[subject.OU] = "${team}"`, bundledH3], options);
}

export function bundledMediaEnv() {
  return {
    ...process.env,
    H3_FFMPEG: path.join(REPO_ROOT, 'media', 'ffmpeg'),
    H3_FFPROBE: path.join(REPO_ROOT, 'media', 'ffprobe'),
  };
}
