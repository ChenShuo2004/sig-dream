import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createServer } from "./fixtures/server.ts";
import { launchBrowser } from "./helpers/browser.ts";
import { buildWorkspacePath } from "../web/src/router/paths.ts";
import { draftStorageKey } from "../web/src/components/chrome/custom-studio/studioStorage.ts";

test("工坊从批量暂停、刷新到逐镜验收和重跑，只发送当前草稿", {
  skip: !process.env.CHROME_PATH || !existsSync("web/dist/index.html"),
  timeout: 60_000,
}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-queue-"));
  const server = await createServer({
    host: "127.0.0.1", port: 0, enableWatcher: false, webDistDir: path.resolve("web/dist"),
    projectsDir: path.join(root, "projects"), configPath: path.join(root, "config.json"),
    templatesPath: path.join(root, "templates.json"),
  });
  const browser = await launchBrowser(t, { executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
  t.after(async () => {
    await browser.close();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const { project } = await server.store.createProject({ name: "测试母版" });
  const picture = await server.store.saveAssetBuffer(project.id, {
    kind: "image", mimeType: "image/png", filename: "test.png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
  });
  const canvas = await server.store.createCanvas(project.id, {
    name: "两个镜头",
    nodes: ["one", "two"].map((id, i) => ({
      id, type: "video", position: { x: 500 * i, y: 0 },
      data: { nodeType: "video", label: "镜头 " + (i + 1), durationSec: 8, status: "idle",
        prompt: "@图片1 向前走", inputAssets: [picture] },
    })),
  });
  const key = draftStorageKey(project.id, canvas.id);
  const { url } = await server.listen(0, "127.0.0.1");
  const page = await browser.newPage();
  await page.setViewport({ width: 1450, height: 920 });
  page.setDefaultTimeout(8500);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(String(e)));
  const runs: string[][] = [];
  let cancelled = false;
  let task = "";
  await page.setRequestInterception(true);
  page.on("request", async req => {
    const target = new URL(req.url());
    const route = target.pathname;
    const reply = (data: unknown) => req.respond({ contentType: "application/json", body: JSON.stringify(data) });
    if (target.origin !== new URL(url).origin && target.protocol.startsWith("http")) return req.abort();
    if (route.endsWith("/studio-libtv/check")) return reply({ account: "模拟账号", token: "test" });
    if (route.endsWith("/studio-libtv")) {
      task = route.split("/").at(-2)!;
      const doc = await server.store.getCanvas(project.id, task);
      runs.push(doc.nodes.map(n => n.data.prompt!));
      await server.store.mutateCanvas(project.id, task, c => ({
        patch: { nodes: c.nodes.map((n, j) => j ? n : { ...n, data: { ...n.data,
          status: "completed" as const, outputAssets: [{
            kind: "video" as const, id: "take-" + runs.length, name: "take.mp4", relativePath: "assets/videos/mock.mp4", createdAt: "",
          }],
        } }) }, meta: null,
      }));
      return reply({ jobId: "mock" });
    }
    if (route.endsWith("/jobs/mock/cancel")) {
      cancelled = true;
      return reply({ ok: true });
    }
    if (route.endsWith("/jobs") && task) return reply({ jobs: [{
      kind: "workflow", id: "mock", canvasId: task, status: cancelled ? "cancelled" : "running",
    }] });
    if (route.endsWith("/run") || route.includes("/studio-libtv")) return req.abort();
    return req.continue();
  });
  const click = async (text: string) => {
    const button = await page.waitForFunction(label =>
      [...document.querySelectorAll<HTMLButtonElement>("dialog.mc button")].find(b =>
        b.offsetWidth && !b.disabled && b.innerText.includes(label)), {}, text);
    await (await button.asElement()!.toElement("button")).click();
  };
  const wait = (text: string) => page.waitForFunction(label =>
    document.querySelector<HTMLDialogElement>("dialog.mc")?.innerText.includes(label), {}, text);
  const open = async () => {
    await page.goto(url + buildWorkspacePath(project.id, "canvas", canvas.id) + "?studio=1", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("dialog.mc[open]");
  };
  const prompt = 'textarea[aria-label="本镜提示词"]';
  async function writePrompt(value: string) {
    await page.waitForSelector(prompt);
    await page.$eval(prompt, el => (el as HTMLTextAreaElement).select());
    await page.keyboard.sendCharacter(value);
    assert.equal(await page.$eval(prompt, el => (el as HTMLTextAreaElement).value), value);
  }
  await open();
  await click("出镜编排");
  await writePrompt("@图片2 错误");
  await wait("引用无效");
  await writePrompt("@图1 向右走");
  await click("一键体检与对比");
  await wait("已检查 2 镜");
  await page.waitForSelector(".mc-diff-change");
  await click("生产中心 ·");
  await click("核对待生成视频 · 2");
  await click("确认费用并生成 2 项");
  await wait("1 / 2 已完成");
  await click("暂停本批队列");
  await wait("断点续跑并核价");
  assert.equal(cancelled, true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await click("断点续跑并核价");
  await wait("确认生成 · 1 项");
  assert.equal(await page.$eval(".prod-cart", el => el.textContent?.includes("镜头 2")), true);
  await click("取消");
  await click("验收通过");
  await wait("验收通过");
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)!).videos?.one?.asset.id === "take-1", {}, key);
  await open();
  assert.equal(await page.$eval(prompt, el => (el as HTMLTextAreaElement).value), "@图1 向右走");
  await click("退回重做");
  await wait("已退回");
  await writePrompt("@图片1 走向窗前");
  await click("单镜重跑并核价");
  await click("确认费用并生成 1 项");
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k + ".versions")!)[0].asset?.id === "take-2", {}, key);
  await click("验收通过");
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)!).videos?.one?.asset.id === "take-2", {}, key);
  assert.deepEqual(runs, [["@图1 向右走", "@图片1 向前走"], ["@图片1 走向窗前"]]);
  assert.equal((await server.store.getCanvas(project.id, canvas.id)).nodes[0].data.prompt, "@图片1 向前走");
  assert.deepEqual(errors, []);
});
