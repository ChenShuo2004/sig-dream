#!/usr/bin/env node
/**
 * OpenTV Local MiniMax H3 Hardware & Service Doctor
 *
 * Probes local CPU/RAM/Disk/GPU hardware and running MiniMax H3 runtimes
 * (FreeVideo, ComfyUI, SGLang, h3.c) with zero external dependencies.
 *
 * Upstream license notes:
 * - FlashML-org/FreeVideo: Apache-2.0 (https://github.com/FlashML-org/FreeVideo)
 * - MiniMax-H3 model weights: subject to upstream MiniMax model license
 * - antirez/h3.c: MIT/BSD-style open-source C inference engine
 *
 * Usage:
 *   node scripts/local-h3/doctor-h3.mjs [--json] [--port 8188] [--install-dir ~/.opentv/local-h3]
 */

import { modelDirectory, verifiedWeights } from './weights.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_PORT = 8188;
const PROBE_TIMEOUT_MS = 1500;

function parseArgs(argv) {
  let json = false;
  let port = DEFAULT_PORT;
  let installDir = path.join(os.homedir(), '.opentv', 'local-h3');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
        port = parsed;
      }
    } else if (arg === '--install-dir' && argv[i + 1]) {
      installDir = path.resolve(argv[++i]);
    }
  }
  return { json, port, installDir };
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function safeExec(cmd, args, timeoutMs = 2000) {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function findBinaryOnPath(names) {
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

function detectFreeDiskGb(targetPath) {
  const candidates = [targetPath, os.homedir(), os.platform() === 'win32' ? 'C:\\' : '/'];
  for (const candidate of candidates) {
    try {
      if (!existsSync(candidate)) continue;
      const stats = statfsSync(candidate);
      const availBytes = Number(stats.bavail) * Number(stats.bsize);
      if (Number.isFinite(availBytes) && availBytes >= 0) {
        return round1(availBytes / 1024 ** 3);
      }
    } catch {
      /* try next candidate */
    }
  }
  return 0;
}

function detectHardware(installDir) {
  const rawPlatform = os.platform();
  const platform = rawPlatform === 'darwin' || rawPlatform === 'win32' ? rawPlatform : 'linux';
  const arch = os.arch();
  const totalRamGb = round1(os.totalmem() / 1024 ** 3);
  const modelDir = modelDirectory(installDir);
  const freeDiskGb = detectFreeDiskGb(existsSync(modelDir) ? modelDir : installDir);

  let cpuModel = os.cpus()?.[0]?.model?.trim() || undefined;
  const appleSilicon = platform === 'darwin' && arch === 'arm64';

  if (platform === 'darwin') {
    const brand = safeExec('sysctl', ['-n', 'machdep.cpu.brand_string']);
    if (brand) cpuModel = brand;
  }

  let gpuVendor = 'unknown';
  let gpuName;
  let vramGb;
  let computeCapability;

  // 1. Check NVIDIA GPU via nvidia-smi
  const nvidiaOut = safeExec('nvidia-smi', [
    '--query-gpu=name,memory.total,compute_cap',
    '--format=csv,noheader,nounits',
  ]);
  if (nvidiaOut) {
    let best = null;
    for (const rawLine of nvidiaOut.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length < 2) continue;
      const name = parts[0];
      const memMib = Number.parseFloat(parts[1]);
      const cap = parts[2] || undefined;
      if (!Number.isFinite(memMib)) continue;
      if (!best || memMib > best.memMib) {
        best = { name, memMib, cap };
      }
    }
    if (best) {
      gpuVendor = 'nvidia';
      gpuName = best.name;
      vramGb = round1(best.memMib / 1024);
      computeCapability = best.cap;
    }
  }

  // 2. Apple Silicon unified memory
  if (gpuVendor === 'unknown' && appleSilicon) {
    gpuVendor = 'apple';
    gpuName = cpuModel || 'Apple Silicon';
  }

  return {
    platform,
    arch,
    ...(cpuModel ? { cpuModel } : {}),
    totalRamGb,
    freeDiskGb,
    gpuVendor,
    ...(gpuName ? { gpuName } : {}),
    ...(vramGb !== undefined ? { vramGb } : {}),
    appleSilicon,
    ...(computeCapability ? { computeCapability } : {}),
  };
}

async function fetchJson(url, timeoutMs = PROBE_TIMEOUT_MS) {
  try {
    const res = await fetch(url, {
      method: 'GET', redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

const weightComponents = ['transformer', 'text_encoder', 'audio_vae', 'video_vae/source'];

function cachedWeightGb(modelDir) {
  let bytes = 0;
  for (const component of weightComponents) {
    const dir = path.join(modelDir, 'FL2VA', component);
    try {
      for (const file of readdirSync(dir, { withFileTypes: true })) {
        if (file.isFile() && /^model(?:-\d+-of-\d+)?\.safetensors$/.test(file.name)) {
          bytes += statSync(path.join(dir, file.name)).blocks * 512;
        }
      }
    } catch {
      continue;
    }
  }
  return Math.floor(bytes / 1024 ** 3);
}

function detectFreeVideoInstallPath(installDir, platform) {
  const candidates = [
    path.join(installDir, 'FreeVideo'),
    path.join(installDir, 'FreeVideo.exe'),
    path.join(installDir, 'FreeVideo.app'),
  ];
  if (platform === 'darwin') {
    candidates.push('/Applications/FreeVideo.app', path.join(os.homedir(), 'Applications', 'FreeVideo.app'));
  } else if (platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'FreeVideo', 'FreeVideo.exe'));
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'FreeVideo', 'FreeVideo.exe'));
    }
  }
  return candidates.find((p) => existsSync(p));
}

function detectComfyUiInstallPath(installDir) {
  const candidates = [
    path.join(installDir, 'ComfyUI'),
    path.join(os.homedir(), 'ComfyUI'),
    path.join(os.homedir(), 'Desktop', 'ComfyUI'),
  ];
  return candidates.find((p) => existsSync(p));
}

function supportsAppleH3(hardware) {
  return hardware.appleSilicon && hardware.totalRamGb >= 24 && Number.parseInt(os.release(), 10) >= 24;
}

function detectH3cBinary(installDir, hardware) {
  const { platform } = hardware;
  const bundled = path.resolve(import.meta.dirname, '../../h3/h3');
  if (platform === 'darwin' && existsSync(bundled)) return supportsAppleH3(hardware) ? bundled : undefined;
  const exeName = platform === 'win32' ? 'h3.exe' : 'h3';
  const candidates = [
    path.join(installDir, 'h3.c', exeName),
    path.join(os.homedir(), 'h3.c', exeName),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return findBinaryOnPath(platform === 'win32' ? ['h3.exe', 'h3'] : ['h3']);
}

async function probeServices(port, installDir, hardware) {
  const { platform, freeDiskGb } = hardware;
  const comfyBaseUrl = `http://127.0.0.1:${port}`;
  const freeVideoPath = detectFreeVideoInstallPath(installDir, platform);
  const comfyUiPath = detectComfyUiInstallPath(installDir);
  const h3cBin = detectH3cBinary(installDir, hardware);
  const h3cModelDir = modelDirectory(installDir);
  const h3cHasWeights = verifiedWeights(installDir, h3cModelDir);
  const h3cReady = Boolean(h3cBin && h3cHasWeights && (platform !== 'darwin' || supportsAppleH3(hardware)));
  const cachedGb = h3cHasWeights || platform === 'win32' ? 0 : cachedWeightGb(h3cModelDir);

  const [statsRes, objInfoRes, sglang30k, sglang8k] = await Promise.all([
    fetchJson(`${comfyBaseUrl}/system_stats`),
    fetchJson(`${comfyBaseUrl}/object_info`),
    fetchJson('http://127.0.0.1:30000/v1/models'),
    fetchJson('http://127.0.0.1:8000/v1/models'),
  ]);

  // Determine whether port 8188 is FreeVideo or generic ComfyUI
  let freeVideoRunning = false;
  let comfyRunning = false;
  let comfyDetail;

  if (statsRes.ok) {
    const objKeys =
      objInfoRes.ok && objInfoRes.data && typeof objInfoRes.data === 'object'
        ? Object.keys(objInfoRes.data)
        : [];
    const statsJson = JSON.stringify(statsRes.data ?? '').toLowerCase();
    const hasFreeVideoNodes = objKeys.some((k) => /freevideo|minimax.?h3|h3.?video/i.test(k));
    const isFreeVideo = hasFreeVideoNodes || statsJson.includes('freevideo') || Boolean(freeVideoPath);

    const deviceName = statsRes.data?.devices?.[0]?.name;
    const version = statsRes.data?.system?.comfyui_version;
    comfyDetail = [
      version ? `v${version}` : null,
      deviceName || null,
      objKeys.length ? `${objKeys.length} nodes` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'Healthy on /system_stats';

    if (isFreeVideo) {
      freeVideoRunning = true;
    } else {
      comfyRunning = true;
    }
  }

  // SGLang / OpenAI-compatible local video server
  let sglangRunning = false;
  let sglangEndpoint;
  let sglangDetail;
  const activeSglang = sglang30k.ok
    ? { endpoint: 'http://127.0.0.1:30000', data: sglang30k.data }
    : sglang8k.ok
      ? { endpoint: 'http://127.0.0.1:8000', data: sglang8k.data }
      : null;

  if (activeSglang) {
    sglangRunning = true;
    sglangEndpoint = activeSglang.endpoint;
    const count = Array.isArray(activeSglang.data?.data) ? activeSglang.data.data.length : 0;
    sglangDetail = count > 0 ? `${count} model(s) exposed on /v1/models` : 'OpenAI-compatible server responding';
  }
  const sglangBin = findBinaryOnPath(['sglang', 'sglang.exe']);

  // Build LocalH3ServiceInfo[]
  const services = [
    {
      engine: 'freevideo',
      running: freeVideoRunning,
      installed: freeVideoRunning || Boolean(freeVideoPath),
      ...(freeVideoRunning ? { endpoint: comfyBaseUrl } : {}),
      ...(freeVideoPath ? { binaryPath: freeVideoPath } : {}),
      detail: freeVideoRunning
        ? comfyDetail
        : freeVideoPath
          ? `Installed at ${freeVideoPath} (not running)`
          : 'Not installed',
    },
    {
      engine: 'comfyui',
      running: comfyRunning,
      installed: comfyRunning || Boolean(comfyUiPath),
      ...(comfyRunning ? { endpoint: comfyBaseUrl } : {}),
      ...(comfyUiPath ? { binaryPath: comfyUiPath } : {}),
      detail: comfyRunning
        ? comfyDetail
        : comfyUiPath
          ? `Installed at ${comfyUiPath} (not running)`
          : 'Not detected on port ' + port,
    },
    {
      engine: 'sglang',
      running: sglangRunning,
      installed: sglangRunning || Boolean(sglangBin),
      ...(sglangEndpoint ? { endpoint: sglangEndpoint } : {}),
      ...(sglangBin ? { binaryPath: sglangBin } : {}),
      detail: sglangRunning
        ? sglangDetail
        : sglangBin
          ? `CLI installed at ${sglangBin} (server stopped)`
          : 'Not detected on ports 30000 / 8000',
    },
    {
      engine: 'h3c',
      running: h3cReady,
      installed: Boolean(h3cBin),
      weightsReady: h3cHasWeights,
      cachedGb,
      lowDisk: !h3cHasWeights && freeDiskGb + cachedGb < 140,
      ...(h3cReady ? { endpoint: `h3c://${h3cModelDir}` } : {}),
      ...(h3cBin ? { binaryPath: h3cBin } : {}),
      detail: h3cBin
        ? h3cReady
          ? `CLI + weights ready (${h3cModelDir})`
          : `Binary found at ${h3cBin} (weights not in ${h3cModelDir})`
        : 'Not installed',
    },
  ];

  return services;
}

function buildCommands() {
  const command = 'opentv_local_h3_status {"action":"start"}';
  return {
    setupCommand: command,
    cnSetupCommand: 'opentv_local_h3_status {"action":"start","mirror":"cn"}',
    startCommand: command,
  };
}

function evaluateRecommendation(hardware, services) {
  const byEngine = new Map(services.map((s) => [s.engine, s]));
  const runningHttp =
    byEngine.get('freevideo')?.running
      ? byEngine.get('freevideo')
      : byEngine.get('comfyui')?.running
        ? byEngine.get('comfyui')
        : byEngine.get('sglang')?.running
          ? byEngine.get('sglang')
          : undefined;
  const h3cReady = byEngine.get('h3c')?.running ? byEngine.get('h3c') : undefined;
  const activeService = runningHttp ?? h3cReady;

  const computeCapNum = hardware.computeCapability ? Number.parseFloat(hardware.computeCapability) : 0;
  const hasStrongNvidia =
    hardware.gpuVendor === 'nvidia' &&
    typeof hardware.vramGb === 'number' &&
    hardware.vramGb >= 8 &&
    computeCapNum >= 8.0;
  const hasStrongApple = supportsAppleH3(hardware);

  let recommendedEngine = 'cloud-fallback';
  let recommendationCode = 'hardware_below_threshold';
  let canRunLocally = false;
  let summary = '';

  const nvidiaLabel = hardware.gpuName
    ? /^nvidia\b/i.test(hardware.gpuName)
      ? hardware.gpuName
      : `NVIDIA ${hardware.gpuName}`
    : 'NVIDIA GPU';

  if (hasStrongNvidia) {
    canRunLocally = true;
    if (byEngine.get('comfyui')?.running) {
      recommendedEngine = 'comfyui';
      recommendationCode = 'nvidia_comfyui_running';
      summary = `${nvidiaLabel} (${hardware.vramGb} GB VRAM, SM ${hardware.computeCapability}) detected with ComfyUI already running — ready to connect.`;
    } else if (byEngine.get('sglang')?.running) {
      recommendedEngine = 'sglang';
      recommendationCode = 'nvidia_sglang_running';
      summary = `${nvidiaLabel} (${hardware.vramGb} GB VRAM, SM ${hardware.computeCapability}) detected with SGLang server already running — ready to connect.`;
    } else if (byEngine.get('freevideo')?.running) {
      recommendedEngine = 'freevideo';
      recommendationCode = 'nvidia_freevideo_running';
      summary = `${nvidiaLabel} (${hardware.vramGb} GB VRAM, SM ${hardware.computeCapability}) detected with FreeVideo already running — ready to connect.`;
    } else {
      recommendedEngine = 'freevideo';
      recommendationCode = 'nvidia_freevideo_recommended';
      summary = `${nvidiaLabel} (${hardware.vramGb} GB VRAM, SM ${hardware.computeCapability}) meets local MiniMax H3 requirements. FreeVideo is recommended.`;
    }
  } else if (hasStrongApple) {
    canRunLocally = true;
    if (byEngine.get('comfyui')?.running) {
      recommendedEngine = 'comfyui';
      recommendationCode = 'apple_comfyui_running';
      summary = `${hardware.gpuName || 'Apple Silicon'} (${hardware.totalRamGb} GB unified RAM) detected with ComfyUI running — ready to connect.`;
    } else if (byEngine.get('sglang')?.running) {
      recommendedEngine = 'sglang';
      recommendationCode = 'apple_sglang_running';
      summary = `${hardware.gpuName || 'Apple Silicon'} (${hardware.totalRamGb} GB unified RAM) detected with SGLang running — ready to connect.`;
    } else if (byEngine.get('freevideo')?.running) {
      recommendedEngine = 'freevideo';
      recommendationCode = 'apple_freevideo_running';
      summary = `${hardware.gpuName || 'Apple Silicon'} (${hardware.totalRamGb} GB unified RAM) detected with FreeVideo running — ready to connect.`;
    } else if (byEngine.get('h3c')?.running) {
      recommendedEngine = 'h3c';
      recommendationCode = 'apple_h3c_ready';
      summary = `${hardware.gpuName || 'Apple Silicon'} (${hardware.totalRamGb} GB unified RAM) with native Metal h3.c + weights ready — click Connect to generate locally.`;
    } else {
      recommendedEngine = 'h3c';
      const isLowDisk = Boolean(byEngine.get('h3c')?.lowDisk);
      recommendationCode = isLowDisk ? 'apple_h3c_low_disk' : 'apple_h3c_recommended';
      const diskNote = isLowDisk
        ? ` Note: MiniMax-H3 FL2VA weights require ~135 GB SSD (${hardware.freeDiskGb} GB free — choose a model folder on an external SSD or cloud MiniMax H3 at $0.015/s).`
        : ' Native Metal h3.c (headless C binary, no external client app) is recommended.';
      summary = `${hardware.gpuName || 'Apple Silicon'} (${hardware.totalRamGb} GB unified RAM) supports native Metal h3.c.${diskNote}`;
    }
  } else if (activeService) {
    canRunLocally = true;
    recommendedEngine = activeService.engine;
    recommendationCode = 'running_service_detected';
    summary = `Detected running local ${activeService.engine} service at ${activeService.endpoint}. Ready to connect to OpenDesign TV.`;
  } else if (hardware.appleSilicon && hardware.totalRamGb >= 24) {
    recommendationCode = 'apple_h3c_os_unsupported';
    summary = 'Local h3.c requires macOS 15 or later. Upgrade macOS or connect to a running service.';
  } else {
    canRunLocally = false;
    recommendedEngine = 'cloud-fallback';
    recommendationCode = 'hardware_below_threshold';
    const hwDesc =
      hardware.gpuVendor === 'nvidia'
        ? `${nvidiaLabel} (${hardware.vramGb ?? '?'} GB VRAM, SM ${hardware.computeCapability ?? '?'})`
        : hardware.appleSilicon
          ? `${hardware.gpuName || 'Apple Silicon'} (${hardware.totalRamGb} GB RAM)`
          : `${hardware.cpuModel || hardware.arch} (${hardware.totalRamGb} GB RAM, no CUDA GPU)`;
    summary = `${hwDesc} is below the recommended local threshold (NVIDIA >= 8GB VRAM Compute 8.0+ or Apple Silicon >= 24GB unified RAM). Use OpenDesign TV cloud MiniMax H3 (minimax/h3-developer at $0.015/s) instead.`;
  }

  return {
    recommendedEngine,
    recommendationCode,
    canRunLocally,
    summary,
    ...(activeService?.endpoint ? { activeEndpoint: activeService.endpoint } : {}),
    ...(activeService?.engine ? { activeEngine: activeService.engine } : {}),
  };
}

function printPretty(report) {
  const c = process.stdout.isTTY
    ? {
        reset: '\x1b[0m',
        bold: '\x1b[1m',
        dim: '\x1b[2m',
        green: '\x1b[32m',
        yellow: '\x1b[33m',
        cyan: '\x1b[36m',
        red: '\x1b[31m',
      }
    : { reset: '', bold: '', dim: '', green: '', yellow: '', cyan: '', red: '' };

  const hw = report.hardware;
  console.log(`\n${c.bold}${c.cyan}OpenDesign TV Local MiniMax H3 Doctor${c.reset}`);
  console.log(`${c.dim}Checked at ${report.checkedAt}${c.reset}\n`);

  console.log(`${c.bold}Hardware${c.reset}`);
  console.log(`  Platform : ${hw.platform} (${hw.arch})`);
  if (hw.cpuModel) console.log(`  CPU      : ${hw.cpuModel}`);
  console.log(`  Memory   : ${hw.totalRamGb} GB RAM  |  Free Disk: ${hw.freeDiskGb} GB`);
  if (hw.gpuVendor === 'nvidia') {
    console.log(`  GPU      : ${hw.gpuName} (${hw.vramGb} GB VRAM, Compute ${hw.computeCapability || 'unknown'})`);
  } else if (hw.appleSilicon) {
    console.log(`  GPU      : ${hw.gpuName || 'Apple Silicon'} (Unified Memory ${hw.totalRamGb} GB)`);
  } else {
    console.log(`  GPU      : ${hw.gpuName || 'None / Unsupported GPU detected'}`);
  }

  console.log(`\n${c.bold}Local Services${c.reset}`);
  for (const svc of report.services) {
    const statusIcon = svc.running
      ? `${c.green}● RUNNING${c.reset}`
      : svc.installed
        ? `${c.yellow}◐ INSTALLED${c.reset}`
        : `${c.dim}○ NOT FOUND${c.reset}`;
    const ep = svc.endpoint ? ` (${svc.endpoint})` : '';
    console.log(`  ${svc.engine.padEnd(10)} ${statusIcon}${ep} ${c.dim}${svc.detail || ''}${c.reset}`);
  }

  console.log(`\n${c.bold}Recommendation${c.reset}`);
  const badge = report.canRunLocally ? `${c.green}LOCAL READY${c.reset}` : `${c.yellow}CLOUD FALLBACK${c.reset}`;
  console.log(`  Status   : ${badge}  (engine: ${report.recommendedEngine})`);
  console.log(`  Summary  : ${report.summary}`);
  if (report.canRunLocally) {
    console.log(`\n${c.bold}Next Steps${c.reset}`);
    if (report.activeEndpoint) {
      console.log(`  Connect  : node scripts/local-h3/register-h3.mjs --base-url "${report.activeEndpoint}" --engine ${report.activeEngine}`);
    } else {
      console.log(`  Setup    : ${report.setupCommand}`);
      console.log(`  CN Mirror: ${report.cnSetupCommand}`);
      console.log(`  Start    : ${report.startCommand}`);
    }
  }
  console.log('');
}

async function main() {
  const { json, port, installDir } = parseArgs(process.argv.slice(2));
  const hardware = detectHardware(installDir);
  const services = await probeServices(port, installDir, hardware);
  const evalResult = evaluateRecommendation(hardware, services);
  const commands = buildCommands();

  const report = {
    checkedAt: new Date().toISOString(),
    hardware,
    services,
    recommendedEngine: evalResult.recommendedEngine,
    recommendationCode: evalResult.recommendationCode,
    canRunLocally: evalResult.canRunLocally,
    summary: evalResult.summary,
    setupCommand: commands.setupCommand,
    startCommand: commands.startCommand,
    cnSetupCommand: commands.cnSetupCommand,
    ...(evalResult.activeEndpoint ? { activeEndpoint: evalResult.activeEndpoint } : {}),
    ...(evalResult.activeEngine ? { activeEngine: evalResult.activeEngine } : {}),
  };

  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    printPretty(report);
  }
}

main().catch((err) => {
  console.error(`doctor-h3 failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
