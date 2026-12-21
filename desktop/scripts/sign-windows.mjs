import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function windowsSigning(env, run = spawnSync) {
  const { CERTUM_EMAIL, CERTUM_OTP, SSIGN_SESSION, SSIGN_PATH, SIGNTOOL_PATH } = env;
  // Read credentials before loading electron-builder. Only ssign should inherit them.
  delete env.CERTUM_EMAIL;
  delete env.CERTUM_OTP;
  delete env.SSIGN_SESSION;
  if (env.RUNNER_ENVIRONMENT !== 'github-hosted' || env.RUNNER_OS !== 'Windows') {
    throw new Error('Certum signing requires an ephemeral GitHub-hosted Windows runner.');
  }
  if (!CERTUM_EMAIL?.trim() || !CERTUM_OTP?.trim() || env.CERTUM_TOKEN) {
    throw new Error('Set CERTUM_EMAIL and CERTUM_OTP in windows-signing. Do not set CERTUM_TOKEN.');
  }
  if (![SSIGN_PATH, SIGNTOOL_PATH, env.RUNNER_TEMP].every(path => path && isAbsolute(path)) ||
      !/^opentv-signing-[a-f0-9]{32}$/.test(SSIGN_SESSION)) {
    throw new Error('Missing Windows signing tools or private session directory.');
  }

  const vendors = {};
  function sign({ path, hash }) {
    if (hash !== 'sha256') throw new Error('Only SHA-256 Windows signing is supported.');
    // NSIS stages its optional elevation helper outside win-unpacked.
    const file = basename(path) === 'elevate.exe' ? 'resources/elevate.exe'
      : relative(resolve('release/win-unpacked'), path).split(sep).join('/');
    const vendor = !isAbsolute(file) && !file.startsWith('../') &&
      !/^(OpenTV\.exe|Uninstall OpenTV\.exe|resources\/app-server\/(media\/(ffmpeg|ffprobe)|connector\/vela)\.exe)$/i.test(file);
    if (vendor && run(SIGNTOOL_PATH, ['verify', '/pa', '/all', path], { stdio: 'ignore' }).status === 0) {
      console.log(`Preserving trusted vendor signature on ${file}`);
      vendors[file] = createHash('sha256').update(readFileSync(path)).digest('hex');
      return;
    }

    // ssign signs in place with SHA-256. Its diagnostics can contain login URLs
    // or server responses, so never forward its output or exception details.
    const result = run(SSIGN_PATH, ['--timestamp-url', 'http://time.certum.pl', '--name', 'OpenDesign TV', path], {
      env: { ...env, CERTUM_EMAIL, CERTUM_OTP, XDG_RUNTIME_DIR: join(env.RUNNER_TEMP, SSIGN_SESSION) },
      stdio: 'ignore', timeout: 180_000,
    });
    if (result.status !== 0) {
      throw new Error(`Certum login, signing or timestamping failed for ${basename(path)} (ssign exit ${result.status}).`);
    }
  }
  return {
    vendors,
    config: {
      forceCodeSigning: true,
      win: {
        // electron-builder signs .exe by default, including extraResources and NSIS helpers.
        signExts: ['.dll', '.DLL', '.EXE'],
        signtoolOptions: { signingHashAlgorithms: ['sha256'], sign },
      },
    },
  };
}

if (import.meta.main) {
  const { config, vendors } = windowsSigning(process.env);
  const { build } = await import('electron-builder');
  await build({ win: ['nsis'], x64: true, publish: 'never', config });
  writeFileSync(join(process.env.RUNNER_TEMP, 'opentv-vendors.json'), JSON.stringify(vendors));
}
