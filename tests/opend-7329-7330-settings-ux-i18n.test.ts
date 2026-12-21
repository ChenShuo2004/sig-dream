import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './helpers/browser.ts';
import type { LocalH3DoctorReport, LocalH3HardwareInfo, LocalH3ServiceInfo } from '../shared/types.ts';
import { createServer } from '../server/index.ts';
import {
  formatLocalH3HardwareBadge,
  formatLocalH3Summary,
  resolveLocalH3RecommendationCode,
} from '../web/src/i18n/local-h3.ts';
import { settingsNav } from '../web/src/i18n/settings-nav.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_DIST_DIR = path.join(REPO_ROOT, 'web', 'dist');

function resolveChromeBinary(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((v): v is string => Boolean(v));
  return candidates.find((p) => existsSync(p)) ?? null;
}

function makeServices(
  overrides?: Partial<Record<LocalH3ServiceInfo['engine'], Partial<LocalH3ServiceInfo>>>,
): LocalH3ServiceInfo[] {
  const engines: LocalH3ServiceInfo['engine'][] = ['freevideo', 'comfyui', 'sglang', 'h3c'];
  return engines.map((engine) => ({
    engine,
    running: false,
    installed: false,
    ...overrides?.[engine],
  }));
}

function makeReport(
  hardware: LocalH3HardwareInfo,
  overrides: Partial<LocalH3DoctorReport> = {},
): LocalH3DoctorReport {
  return {
    checkedAt: '2026-12-16T07:00:00.000Z',
    hardware,
    services: makeServices(),
    recommendedEngine: 'cloud-fallback',
    canRunLocally: false,
    summary: 'English fallback summary',
    setupCommand: 'bash scripts/local-h3/setup-h3.sh',
    startCommand: 'bash scripts/local-h3/start-h3.sh',
    cnSetupCommand: 'bash scripts/local-h3/setup-h3.sh --mirror cn',
    ...overrides,
  };
}

interface LocaleExpectation {
  localeValue: 'zh-CN' | 'en-US';
  emptyTitle: string;
  clearLabel: string;
  forbidUntranslatedEnglish: boolean;
}

const LOCALE_EXPECTATIONS: Record<'zh-CN' | 'en-US', LocaleExpectation> = {
  'zh-CN': {
    localeValue: 'zh-CN',
    emptyTitle: settingsNav['zh-CN'].noMatchingSettings,
    clearLabel: settingsNav['zh-CN'].clearSearch,
    forbidUntranslatedEnglish: true,
  },
  'en-US': {
    localeValue: 'en-US',
    emptyTitle: settingsNav['en-US'].noMatchingSettings,
    clearLabel: settingsNav['en-US'].clearSearch,
    forbidUntranslatedEnglish: false,
  },
};

describe('OPEND-7329 & OPEND-7330: Settings nav empty state & Local H3 i18n', () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  after(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('localizes all Local H3 hardware & disk branches in zh-CN and en-US (with and without recommendationCode)', () => {
    // 1. Apple Silicon with low disk (< 140 GB) — exact OPEND-7330 scenario
    const appleLowDiskHw: LocalH3HardwareInfo = {
      platform: 'darwin',
      arch: 'arm64',
      cpuModel: 'Apple M5 Pro',
      totalRamGb: 48,
      freeDiskGb: 70.7,
      gpuVendor: 'apple',
      gpuName: 'Apple M5 Pro',
      appleSilicon: true,
    };
    const appleLowDisk = makeReport(appleLowDiskHw, {
      recommendedEngine: 'h3c',
      recommendationCode: 'apple_h3c_low_disk',
      canRunLocally: true,
    });
    const zhLowDisk = formatLocalH3Summary(appleLowDisk, 'zh-CN');
    const enLowDisk = formatLocalH3Summary(appleLowDisk, 'en-US');
    assert.ok(zhLowDisk.includes('Apple M5 Pro（48 GB 统一内存）'), zhLowDisk);
    assert.ok(zhLowDisk.includes('135 GB'), zhLowDisk);
    assert.ok(zhLowDisk.includes('70.7 GB'), zhLowDisk);
    assert.ok(zhLowDisk.includes('外接 SSD'), zhLowDisk);
    assert.ok(!zhLowDisk.includes('supports native Metal'), zhLowDisk);
    assert.ok(!zhLowDisk.includes('weights require'), zhLowDisk);
    assert.ok(enLowDisk.includes('Apple M5 Pro (48 GB unified RAM) supports native Metal h3.c.'), enLowDisk);
    assert.ok(enLowDisk.includes('70.7 GB free'), enLowDisk);

    // Legacy report without recommendationCode derives the exact same code & copy
    const legacyAppleLowDisk = { ...appleLowDisk, recommendationCode: undefined };
    assert.equal(resolveLocalH3RecommendationCode(legacyAppleLowDisk), 'apple_h3c_low_disk');
    assert.equal(formatLocalH3Summary(legacyAppleLowDisk, 'zh-CN'), zhLowDisk);

    // 2. Apple Silicon with sufficient disk (>= 140 GB)
    const appleEnoughDisk = makeReport(
      { ...appleLowDiskHw, freeDiskGb: 260 },
      { recommendedEngine: 'h3c', canRunLocally: true },
    );
    assert.equal(resolveLocalH3RecommendationCode(appleEnoughDisk), 'apple_h3c_recommended');
    const zhEnough = formatLocalH3Summary(appleEnoughDisk, 'zh-CN');
    const enEnough = formatLocalH3Summary(appleEnoughDisk, 'en-US');
    assert.ok(zhEnough.includes('推荐使用原生 Metal h3.c'), zhEnough);
    assert.ok(!zhEnough.includes('135 GB'), zhEnough);
    assert.ok(enEnough.includes('Native Metal h3.c (headless C binary'), enEnough);

    // 3. Apple Silicon with h3.c + weights ready
    const appleH3cReady = makeReport(appleLowDiskHw, {
      services: makeServices({ h3c: { running: true, installed: true, endpoint: 'h3c:///models/MiniMax-H3' } }),
      recommendedEngine: 'h3c',
      canRunLocally: true,
      activeEngine: 'h3c',
      activeEndpoint: 'h3c:///models/MiniMax-H3',
    });
    assert.equal(resolveLocalH3RecommendationCode(appleH3cReady), 'apple_h3c_ready');
    assert.ok(formatLocalH3Summary(appleH3cReady, 'zh-CN').includes('模型权重均已就绪'));
    assert.ok(formatLocalH3Summary(appleH3cReady, 'en-US').includes('weights ready'));

    // 4. NVIDIA CUDA strong GPU (recommended + running branches + no duplicate NVIDIA prefix)
    const nvidiaHw: LocalH3HardwareInfo = {
      platform: 'linux',
      arch: 'x64',
      totalRamGb: 64,
      freeDiskGb: 500,
      gpuVendor: 'nvidia',
      gpuName: 'NVIDIA GeForce RTX 4090',
      vramGb: 24,
      appleSilicon: false,
      computeCapability: '8.9',
    };
    const nvidiaRec = makeReport(nvidiaHw, { recommendedEngine: 'freevideo', canRunLocally: true });
    assert.equal(resolveLocalH3RecommendationCode(nvidiaRec), 'nvidia_freevideo_recommended');
    const zhNvidia = formatLocalH3Summary(nvidiaRec, 'zh-CN');
    const enNvidia = formatLocalH3Summary(nvidiaRec, 'en-US');
    assert.ok(zhNvidia.includes('NVIDIA GeForce RTX 4090（24 GB 显存，SM 8.9）'), zhNvidia);
    assert.ok(!zhNvidia.includes('NVIDIA NVIDIA'), zhNvidia);
    assert.ok(zhNvidia.includes('推荐使用 FreeVideo'), zhNvidia);
    assert.ok(enNvidia.includes('FreeVideo is recommended.'), enNvidia);

    const nvidiaComfy = makeReport(nvidiaHw, {
      services: makeServices({ comfyui: { running: true, installed: true, endpoint: 'http://127.0.0.1:8188' } }),
      recommendedEngine: 'comfyui',
      canRunLocally: true,
    });
    assert.equal(resolveLocalH3RecommendationCode(nvidiaComfy), 'nvidia_comfyui_running');
    assert.ok(formatLocalH3Summary(nvidiaComfy, 'zh-CN').includes('ComfyUI 正在运行'));

    const nvidiaSglang = makeReport(nvidiaHw, {
      services: makeServices({ sglang: { running: true, installed: true, endpoint: 'http://127.0.0.1:30000' } }),
      recommendedEngine: 'sglang',
      canRunLocally: true,
    });
    assert.equal(resolveLocalH3RecommendationCode(nvidiaSglang), 'nvidia_sglang_running');
    assert.ok(formatLocalH3Summary(nvidiaSglang, 'zh-CN').includes('SGLang 服务正在运行'));

    const nvidiaFreeVideo = makeReport(nvidiaHw, {
      services: makeServices({ freevideo: { running: true, installed: true, endpoint: 'http://127.0.0.1:8188' } }),
      recommendedEngine: 'freevideo',
      canRunLocally: true,
    });
    assert.equal(resolveLocalH3RecommendationCode(nvidiaFreeVideo), 'nvidia_freevideo_running');
    assert.ok(formatLocalH3Summary(nvidiaFreeVideo, 'zh-CN').includes('FreeVideo 正在运行'));

    // 5. Unsupported / below-threshold chips (Apple < 24GB, old NVIDIA, CPU-only)
    const apple16 = makeReport({
      ...appleLowDiskHw,
      gpuName: 'Apple M2',
      totalRamGb: 16,
    });
    assert.equal(resolveLocalH3RecommendationCode(apple16), 'hardware_below_threshold');
    const zhApple16 = formatLocalH3Summary(apple16, 'zh-CN');
    assert.ok(zhApple16.includes('Apple M2（16 GB 统一内存）'), zhApple16);
    assert.ok(zhApple16.includes('暂未达到本地推荐运行门槛'), zhApple16);

    const cpuOnly = makeReport({
      platform: 'linux',
      arch: 'x64',
      cpuModel: 'Intel Core i7-13700K',
      totalRamGb: 32,
      freeDiskGb: 300,
      gpuVendor: 'unknown',
      appleSilicon: false,
    });
    const zhCpuOnly = formatLocalH3Summary(cpuOnly, 'zh-CN');
    const enCpuOnly = formatLocalH3Summary(cpuOnly, 'en-US');
    assert.ok(zhCpuOnly.includes('无 CUDA 显卡'), zhCpuOnly);
    assert.ok(enCpuOnly.includes('no CUDA GPU'), enCpuOnly);

    // 6. Active service detected on below-threshold hardware
    const fallbackRunning = makeReport(cpuOnly.hardware, {
      services: makeServices({ sglang: { running: true, installed: true, endpoint: 'http://127.0.0.1:30000' } }),
      recommendedEngine: 'sglang',
      canRunLocally: true,
      activeEngine: 'sglang',
      activeEndpoint: 'http://127.0.0.1:30000',
    });
    assert.equal(resolveLocalH3RecommendationCode(fallbackRunning), 'running_service_detected');
    assert.ok(formatLocalH3Summary(fallbackRunning, 'zh-CN').includes('http://127.0.0.1:30000'));

    // 7. Hardware badge localization
    assert.equal(formatLocalH3HardwareBadge(appleLowDiskHw, 'zh-CN'), 'Apple M5 Pro · 48 GB 统一内存');
    assert.equal(formatLocalH3HardwareBadge(appleLowDiskHw, 'en-US'), 'Apple M5 Pro · 48 GB Unified RAM');
    assert.equal(formatLocalH3HardwareBadge(nvidiaHw, 'zh-CN'), 'NVIDIA GeForce RTX 4090 · 24 GB 显存 (SM 8.9)');
    assert.equal(formatLocalH3HardwareBadge(nvidiaHw, 'en-US'), 'NVIDIA GeForce RTX 4090 · 24 GB VRAM (SM 8.9)');
    assert.equal(formatLocalH3HardwareBadge(cpuOnly.hardware, 'zh-CN'), 'Intel Core i7-13700K · 32 GB 内存');
    assert.equal(formatLocalH3HardwareBadge(cpuOnly.hardware, 'en-US'), 'Intel Core i7-13700K · 32 GB RAM');
  });

  it('verifies Settings search empty state, clear controls, and Local H3 i18n in headless Chrome (light + dark, zh + en)', async (t) => {
    const chrome = resolveChromeBinary();
    if (!chrome || !existsSync(path.join(WEB_DIST_DIR, 'index.html'))) {
      t.skip('Chrome binary or web/dist not available');
      return;
    }

    const root = await makeTempDir('opentv-7329-7330-e2e-');
    const handle = await createServer({
      projectsDir: path.join(root, 'projects'),
      configPath: path.join(root, 'config.json'),
      templatesPath: path.join(root, 'templates.json'),
      webDistDir: WEB_DIST_DIR,
      prismCatalog: { env: 'off' },
      enableWatcher: false,
      tracking: { spmA: null },
    });
    const addr = await handle.listen(0, '127.0.0.1');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const browser = await launchBrowser(t, {
      executablePath: chrome,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
    });

    t.after(() => handle.close());
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 800 });

      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => {
        pageErrors.push(err instanceof Error ? err.message : String(err));
      });

      let mockedDoctorReport: LocalH3DoctorReport | null = null;
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        if (mockedDoctorReport && req.url().includes('/api/local-h3/status')) {
          void req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(mockedDoctorReport),
          });
          return;
        }
        void req.continue();
      });

      await page.goto(`${baseUrl}/settings/appearance`, {
        waitUntil: 'domcontentloaded',
        timeout: 20_000,
      });
      await page.waitForSelector('[data-testid="settings-modal"]', { timeout: 15_000 });

      const switchThemeAndLocale = async (locale: 'zh-CN' | 'en-US' | 'ja-JP' | 'ko-KR', theme: 'light' | 'dark') => {
        await page.click('[data-testid="settings-nav-appearance"]');
        await page.waitForSelector(`[data-testid="settings-theme-${theme}"]`, { timeout: 5_000 });
        await page.click(`[data-testid="settings-theme-${theme}"]`);

        await page.click('[data-testid="settings-nav-general"]');
        await page.waitForSelector('[data-testid="settings-language-select"]', { timeout: 5_000 });
        await page.click('[data-testid="settings-language-select"]');
        const optionSel = `[data-testid="settings-language-select-option-${locale}"]`;
        await page.waitForSelector(optionSel, { timeout: 5_000 });
        await page.click(optionSel);

        await page.click('[data-testid="settings-nav-local-h3"]');
        await page.waitForSelector('[data-testid="local-h3-summary"]', { timeout: 15_000 });
        await page.waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="local-h3-summary"]');
            return Boolean(el && el.textContent && !el.textContent.includes('正在检测') && !el.textContent.includes('Probing'));
          },
          { timeout: 15_000 },
        );
      };

      const runCase = async (locale: 'zh-CN' | 'en-US' | 'ja-JP' | 'ko-KR', theme: 'light' | 'dark') => {
        const expected = LOCALE_EXPECTATIONS[locale === 'zh-CN' ? 'zh-CN' : 'en-US'];
        await switchThemeAndLocale(locale, theme);

        // Verify OPEND-7330 on live or mocked report
        const summaryText = await page.$eval('[data-testid="local-h3-summary"]', (el) => el.textContent || '');
        const gpuBadgeText = await page.$eval('[data-testid="local-h3-gpu-badge"]', (el) => el.textContent || '');
        assert.ok(summaryText.length > 15, `Expected non-empty summary, got: ${summaryText}`);
        if (expected.forbidUntranslatedEnglish) {
          assert.ok(
            !/supports native Metal|weights require|meets local MiniMax|below the recommended/i.test(summaryText),
            `Unexpected untranslated English in zh-CN summary: ${summaryText}`,
          );
          assert.ok(!/Unified RAM/i.test(gpuBadgeText), `Unexpected English badge in zh-CN: ${gpuBadgeText}`);
        }

        // Verify OPEND-7329: search clear button + empty state + DOM bounds
        const inputSel = '[data-testid="settings-nav-search-input"]';
        const clearBtnSel = '[data-testid="settings-nav-search-clear"]';
        const emptySel = '[data-testid="settings-nav-empty"]';
        const emptyClearSel = '[data-testid="settings-nav-empty-clear"]';

        assert.equal(await page.$(clearBtnSel), null);
        assert.equal(await page.$(emptySel), null);

        await page.click(inputSel);
        await page.type(inputSel, 'xyz');
        await page.waitForSelector(emptySel, { timeout: 5_000 });
        await page.waitForSelector(clearBtnSel, { timeout: 5_000 });

        const emptyText = await page.$eval(emptySel, (el) => el.textContent || '');
        assert.ok(emptyText.includes(expected.emptyTitle), emptyText);
        assert.ok(emptyText.includes(expected.clearLabel), emptyText);

        // DOM boundary assertions: clear button inside search wrap without overlapping input; empty state inside nav rail
        const bounds = await page.evaluate(() => {
          const rect = (sel: string) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            };
          };
          return {
            nav: rect('.otv-sc-nav'),
            wrap: rect('.otv-sc-search-wrap'),
            input: rect('[data-testid="settings-nav-search-input"]'),
            clear: rect('[data-testid="settings-nav-search-clear"]'),
            empty: rect('[data-testid="settings-nav-empty"]'),
            emptyClear: rect('[data-testid="settings-nav-empty-clear"]'),
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
        });
        assert.ok(bounds.nav && bounds.wrap && bounds.input && bounds.clear && bounds.empty && bounds.emptyClear);
        assert.ok(bounds.scrollWidth <= bounds.innerWidth + 1, 'No horizontal overflow');
        assert.ok(bounds.clear.right <= bounds.wrap.right + 1, 'Clear button stays inside search wrap');
        assert.ok(
          bounds.clear.top >= bounds.wrap.top - 1 && bounds.clear.bottom <= bounds.wrap.bottom + 1,
          'Clear button vertically contained',
        );
        assert.ok(bounds.input.right <= bounds.clear.left + 1, 'Search input does not overlap clear button');
        assert.ok(
          bounds.empty.left >= bounds.nav.left - 1 && bounds.empty.right <= bounds.nav.right + 1,
          'Empty state stays within nav rail',
        );
        assert.ok(
          bounds.emptyClear.right <= bounds.empty.right + 1 && bounds.emptyClear.bottom <= bounds.empty.bottom + 1,
          'Empty clear CTA inside empty card',
        );

        // Clicking empty-state clear button restores full nav
        await page.click(emptyClearSel);
        await page.waitForFunction(
          () =>
            !document.querySelector('[data-testid="settings-nav-empty"]') &&
            document.querySelectorAll('[data-testid^="settings-nav-"]').length >= 10,
          { timeout: 5_000 },
        );
        const valAfterEmptyClear = await page.$eval(inputSel, (el) => (el as HTMLInputElement).value);
        assert.equal(valAfterEmptyClear, '');

        // Typing matching query shows filtered items & inline clear button restores full list
        await page.type(inputSel, 'h3');
        await page.waitForSelector(clearBtnSel, { timeout: 5_000 });
        assert.equal(await page.$(emptySel), null);
        await page.click(clearBtnSel);
        await page.waitForFunction(
          () => !document.querySelector('[data-testid="settings-nav-search-clear"]'),
          { timeout: 5_000 },
        );

        // Escape clears search without closing settings
        await page.click(inputSel);
        await page.type(inputSel, 'xyz');
        await page.waitForSelector(emptySel, { timeout: 5_000 });
        await page.keyboard.press('Escape');
        await page.waitForFunction(
          () =>
            !document.querySelector('[data-testid="settings-nav-empty"]') &&
            Boolean(document.querySelector('[data-testid="settings-modal"]')),
          { timeout: 5_000 },
        );
      };

      // Live doctor report on host machine (zh-CN light & en-US dark)
      await runCase('zh-CN', 'light');
      await runCase('en-US', 'dark');
      // Settings navigation and H3 use English until their translations are available.
      await runCase('ja-JP', 'light');
      await runCase('ko-KR', 'dark');

      // Also verify mocked Apple Silicon low-disk report explicitly in zh-CN dark mode
      mockedDoctorReport = makeReport(
        {
          platform: 'darwin',
          arch: 'arm64',
          cpuModel: 'Apple M5 Pro',
          totalRamGb: 48,
          freeDiskGb: 70.7,
          gpuVendor: 'apple',
          gpuName: 'Apple M5 Pro',
          appleSilicon: true,
        },
        {
          recommendedEngine: 'h3c',
          recommendationCode: 'apple_h3c_low_disk',
          canRunLocally: true,
        },
      );
      await switchThemeAndLocale('zh-CN', 'dark');
      await page.click('[data-testid="local-h3-rescan-btn"]');
      await page.waitForFunction(
        () => Boolean(document.querySelector('[data-testid="local-h3-summary"]')?.textContent?.includes('70.7 GB')),
        { timeout: 10_000 },
      );
      const zhMockSummary = await page.$eval('[data-testid="local-h3-summary"]', (el) => el.textContent || '');
      assert.ok(zhMockSummary.includes('Apple M5 Pro（48 GB 统一内存）'), zhMockSummary);
      assert.ok(zhMockSummary.includes('70.7 GB'), zhMockSummary);

      // Even a stale report with an installed helper must not advertise a
      // weights button on an unsupported Mac. Each mock has a distinct summary.
      const rescan = async (report: LocalH3DoctorReport, text: string) => {
        mockedDoctorReport = report;
        await page.click('[data-testid="local-h3-rescan-btn"]');
        await page.waitForFunction((needle: string) =>
          document.querySelector('[data-testid="local-h3-summary"]')?.textContent?.includes(needle),
          { timeout: 10_000 }, text);
      };
      const apple = mockedDoctorReport.hardware;
      for (const [arch, ram, code, text] of [
        ['x64', 32, 'hardware_below_threshold', 'Intel Mac'],
        ['arm64', 16, 'hardware_below_threshold', '16 GB'],
        ['arm64', 48, 'apple_h3c_os_unsupported', 'macOS 15'],
      ] as const) {
        await rescan(makeReport({
          ...apple, arch, totalRamGb: ram, cpuModel: 'Intel Mac', appleSilicon: arch === 'arm64',
        }, {
          recommendationCode: code, services: makeServices({ h3c: { installed: true, weightsReady: false } }),
        }), text);
        const cardText = await page.$eval('[data-testid="local-h3-card"]', el => el.textContent);
        assert.match(cardText, /推荐使用云端/);
        assert.doesNotMatch(cardText, /缺模型权重|下载权重并启用/);
        for (const selector of ['start-btn', 'guidance', 'cn-mirror-toggle']) {
          assert.equal(await page.$('[data-testid="local-h3-' + selector + '"]'), null);
        }
      }
      await rescan(makeReport({
        ...apple, platform: 'win32', arch: 'x64', appleSilicon: false,
        gpuVendor: 'nvidia', gpuName: 'NVIDIA RTX 4090', vramGb: 24, computeCapability: '8.9',
      }, {
        recommendedEngine: 'freevideo', recommendationCode: 'nvidia_freevideo_recommended', canRunLocally: true,
      }), 'RTX 4090');
      const mirrorSelector = '[data-testid="local-h3-cn-mirror-toggle"]';
      const checked = () => page.$eval(mirrorSelector, el => (el as HTMLInputElement).checked);
      const previous = await checked();
      await page.click(mirrorSelector);
      assert.equal(await checked(), !previous);
      assert.equal(await page.$('[data-testid="local-h3-folder"]'), null);
      assert.ok(await page.$('[data-testid="local-h3-start-btn"]'));

      // Verify narrow viewport (<= 720px): search bar stays un-squished and empty-state row keeps icon beside title
      await page.setViewport({ width: 640, height: 800 });
      await page.click('[data-testid="settings-nav-search-input"]');
      await page.type('[data-testid="settings-nav-search-input"]', 'xyz');
      await page.waitForSelector('[data-testid="settings-nav-empty"]', { timeout: 5_000 });
      const narrowBounds = await page.evaluate(() => {
        const rect = (sel: string) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        };
        return {
          nav: rect('.otv-sc-nav'),
          wrap: rect('.otv-sc-search-wrap'),
          clear: rect('[data-testid="settings-nav-search-clear"]'),
          empty: rect('[data-testid="settings-nav-empty"]'),
          emptyIcon: rect('.otv-sc-nav-empty-icon'),
          emptyStatus: rect('.otv-sc-nav-empty-status'),
          emptyClear: rect('[data-testid="settings-nav-empty-clear"]'),
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      assert.ok(
        narrowBounds.nav &&
          narrowBounds.wrap &&
          narrowBounds.clear &&
          narrowBounds.empty &&
          narrowBounds.emptyIcon &&
          narrowBounds.emptyStatus &&
          narrowBounds.emptyClear,
      );
      assert.ok(narrowBounds.scrollWidth <= narrowBounds.innerWidth + 1, 'No horizontal overflow at 640px');
      assert.ok(narrowBounds.wrap.height >= 30, `Search wrap must not collapse at 640px, got ${narrowBounds.wrap.height}px`);
      assert.ok(
        narrowBounds.clear.top >= narrowBounds.wrap.top - 1 && narrowBounds.clear.bottom <= narrowBounds.wrap.bottom + 1,
        'Clear button stays vertically inside search wrap at 640px',
      );
      assert.ok(
        narrowBounds.emptyStatus.left - narrowBounds.emptyIcon.right <= 20,
        'Empty-state icon stays adjacent to title at 640px',
      );
      assert.ok(
        narrowBounds.emptyClear.right <= narrowBounds.empty.right + 1 &&
          narrowBounds.empty.bottom <= narrowBounds.nav.bottom + 1,
        'Empty-state row fits inside narrow nav rail without clipping',
      );

      assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    }
  });
});
