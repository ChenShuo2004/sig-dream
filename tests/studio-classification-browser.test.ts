import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { CURATED_MODELS } from "../shared/model-presets.ts";
import { VALID_MP4_BUFFER, VALID_PNG_BUFFER } from "./fixtures/media.ts";
import { createServer } from "./fixtures/server.ts";
import { launchBrowser } from "./helpers/browser.ts";
import { draftStorageKey } from "../web/src/components/chrome/custom-studio/studioStorage.ts";
import { buildWorkspacePath } from "../web/src/router/paths.ts";

test("专业工作台加载旧稿，新增、改类、刷新、手动确认均同步五库数量", {
  skip: !process.env.CHROME_PATH || !existsSync("web/dist/index.html"),
  timeout: 60_000,
}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-kinds-"));
  const server = await createServer({
    host: "127.0.0.1", port: 0, enableWatcher: false, webDistDir: path.resolve("web/dist"),
    projectsDir: path.join(root, "projects"), configPath: path.join(root, "config.json"),
    templatesPath: path.join(root, "templates.json"),
  });
  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const browser = await launchBrowser(t, { executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const { project } = await server.store.createProject({ name: "五库测试" });
  const picture = await server.store.saveAssetBuffer(project.id, {
    kind: "image", filename: "upload.png", buffer: VALID_PNG_BUFFER,
  });
  const labels = ["图4 · C03 · 白衬衣男子", "图1 · S01 · 城市屋顶", "SH03 · 窗边桌面", "P01 · 钥匙", "服装 · 礼服", "未命名"];
  const canvas = await server.store.createCanvas(project.id, {
    name: "分类母版",
    nodes: labels.map((label, j) => ({
      id: "node" + j, type: "image" as const, position: { x: 0, y: j * 350 },
      data: {
        nodeType: "image" as const, label, status: "completed" as const, outputAssets: [picture],
        ...(j === 2 ? { studioItem: { kind: "场景" } } : {}),
      },
    })),
  });
  const { url } = await server.listen(0, "127.0.0.1");
  const key = draftStorageKey(project.id, canvas.id);
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.setViewport({ width: 1500, height: 970 });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.setRequestInterception(true);
  page.on("request", request => {
    const target = new URL(request.url());
    if (target.protocol.startsWith("http") && target.origin !== new URL(url).origin) return request.abort();
    if (/\/(?:run|run-review|studio-libtv)(?:\/|$)/.test(target.pathname)) {
      errors.push("unexpected generation");
      return request.abort();
    }
    return request.continue();
  });
  await page.evaluateOnNewDocument((k, name) => {
    if (!localStorage.getItem(k)) {
      localStorage.setItem(k, JSON.stringify({
        items: { node0: { id: "node0", kind: "场景", name, note: "保留备注" } },
      }));
    }
  }, key, labels[0]);
  const counts = async (expected: number[]) => {
    await page.waitForSelector("dialog.mc[open] nav small");
    assert.deepEqual(await page.$$eval("dialog.mc nav small", els => els.map(el => Number(el.textContent))), expected);
  };
  const click = async (text: string) => {
    const handle = await page.waitForFunction(label =>
      [...document.querySelectorAll<HTMLButtonElement>("dialog.mc button")].find(el =>
        el.offsetWidth && !el.disabled && el.innerText.includes(label)), {}, text);
    await (await handle.asElement()!.toElement("button")).click();
  };
  const field = ".st-grid article .mc-two select";
  const entry = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).items.node0, key);
  await page.goto(url + buildWorkspacePath(project.id, "canvas", canvas.id) + "?studio=1", { waitUntil: "domcontentloaded" });
  await counts([1, 1, 1, 1, 2]);
  assert.equal((await entry()).kind, "角色");
  assert.equal((await entry()).note, "保留备注");
  await click("角色库");
  await page.waitForSelector(field);
  assert.match(await page.$eval(".st-grid article h4", el => el.textContent), /白衬衣男子/);
  await page.select(field, "场景");
  await counts([0, 1, 2, 1, 2]);
  assert.equal((await entry()).kindSource, "manual");
  await click("造型库");
  await click("新增造型");
  await counts([0, 2, 2, 1, 2]);
  await click("分镜图");
  await click("未命名");
  assert.equal(await page.$eval(field, el => (el as HTMLSelectElement).value), "");
  await page.select(field, "道具");
  await counts([0, 2, 2, 2, 1]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await counts([0, 2, 2, 2, 1]);
  assert.equal((await entry()).kind, "场景");
  assert.equal((await entry()).note, "保留备注");
  await page.click('dialog.mc header button[aria-label="关闭"]');
  const clip = await server.store.saveAssetBuffer(project.id, {
    kind: "video", filename: "edited.mp4", buffer: VALID_MP4_BUFFER,
  });
  const cut = await server.store.createCanvas(project.id, {
    name: "已剪辑母版",
    nodes: [{
      id: "clip", type: "video", position: { x: 160, y: 120 },
      data: {
        nodeType: "video", status: "completed", label: "已剪辑",
        model: "minimax/h3-developer/text-to-video", providerId: "atlascloud", mode: "text-to-video",
        durationSec: 4.5, aspectRatio: "16:9", resolution: "720p", outputAssets: [clip],
      },
    }],
  });
  t.mock.method(server.providers, "listProviders", async () => [
    { id: "atlascloud", kind: "atlascloud", name: "AtlasCloud", enabled: true, hasApiKey: true },
  ]);
  t.mock.method(server.providers, "listModelsWithWarnings", async () => ({
    models: CURATED_MODELS.map(m => m.modality === "video" ? {
      ...m, capabilities: { ...m.capabilities, durations: [5, 10], defaultDuration: 5 },
    } : m),
    warnings: [],
  }));
  await page.goto(url + buildWorkspacePath(project.id, "canvas", cut.id), { waitUntil: "domcontentloaded" });
  const selector = '.react-flow__node[data-id="clip"]';
  await page.waitForSelector(selector);
  await page.$eval(selector, el => (el as HTMLElement).click());
  await page.waitForSelector(selector + ".selected");
  await page.waitForSelector(".otv-param-dock");
  await page.click(".master-launch");
  await page.waitForSelector("dialog.mc[open]");
  assert.match(await page.$eval(".mh-strip b", el => el.textContent), /4\.5s/);
  const after = await server.store.getCanvas(project.id, cut.id);
  assert.equal(after.nodes[0].data.durationSec, 4.5);
  assert.equal(after.nodes[0].data.stale, undefined);
  assert.deepEqual(errors, []);
});
