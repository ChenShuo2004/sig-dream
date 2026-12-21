import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { VALID_MP4_BUFFER, VALID_PNG_BUFFER } from "./fixtures/media.ts";
import { createServer } from "./fixtures/server.ts";
import { launchBrowser } from "./helpers/browser.ts";
import { buildWorkspacePath } from "../web/src/router/paths.ts";
import { draftStorageKey } from "../web/src/components/chrome/custom-studio/studioStorage.ts";
import { probeMedia } from "../server/media/ffmpeg.ts";

test("引导与专业工作台共用正式通道，批量客户可体检、合成并回读本地成片", {
  skip: !process.env.CHROME_PATH || !existsSync("web/dist/index.html"),
  timeout: 90_000,
}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-delivery-"));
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
  const { project } = await server.store.createProject({ name: "工坊交付" });
  const picture = await server.store.saveAssetBuffer(project.id, {
    kind: "image", filename: "role.png", buffer: VALID_PNG_BUFFER,
  });
  const video = await server.store.saveAssetBuffer(project.id, {
    kind: "video", filename: "shot.mp4", buffer: VALID_MP4_BUFFER,
  });
  const canvas = await server.store.createCanvas(project.id, {
    name: "交付母版", nodes: [
      { id: "hero", type: "image", position: { x: 0, y: 0 }, data: {
        nodeType: "image", status: "completed", label: "角色 01", outputAssets: [picture],
      } },
      { id: "shot", type: "video", position: { x: 500, y: 0 }, data: {
        nodeType: "video", status: "completed", durationSec: 8, label: "镜头 01",
        resolution: "720p", prompt: "@图片1 举手", outputAssets: [video],
      } },
    ], edges: [{ id: "ref", source: "hero", target: "shot" }],
  });
  const { url } = await server.listen(0, "127.0.0.1");
  const page = await browser.newPage();
  page.setDefaultTimeout(12_000);
  await page.setViewport({ width: 1440, height: 960 });
  const key = draftStorageKey(project.id, canvas.id);
  const href = url + buildWorkspacePath(project.id, "canvas", canvas.id) + "?studio=1";
  const calls: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", err => errors.push(String(err)));
  page.on("dialog", d => void d.accept());
  await page.evaluateOnNewDocument(k => {
    const model = JSON.stringify(["native", "old"]);
    localStorage.setItem("studio.defaults", JSON.stringify({ image: model, video: model }));
    localStorage.setItem(k + ".models", JSON.stringify({ "video:shot": model, "style:hero": model }));
    if (!localStorage.getItem("studio.layout")) localStorage.setItem("studio.layout", "guide");
  }, key);
  let ready = false;
  let testMode = false;
  await page.setRequestInterception(true);
  page.on("request", async req => {
    const target = new URL(req.url());
    const route = target.pathname;
    const reply = (data: unknown, status = 200) => req.respond({ status, contentType: "application/json", body: JSON.stringify(data) });
    if (target.origin !== new URL(url).origin && target.protocol.startsWith("http")) return req.abort();
    if (route.endsWith("/models")) return reply({ models: ["image", "video"].map(modality => ({
      id: "old", name: "自带模型", modality, providerId: "native", providerKind: "local-agent",
    })) });
    if (route.endsWith("/studio-libtv/check")) return ready
      ? reply({ account: "本地模拟", token: "checked" }) : reply({ error: "LibTV 暂停生成" }, 403);
    if (testMode && route.endsWith("/run-review")) return reply({ rows: [] });
    if (route.endsWith("/studio-libtv") || (testMode && route.endsWith("/run"))) {
      const id = route.split("/").at(-2)!;
      const task = await server.store.getCanvas(project.id, id);
      const n = task.nodes[0];
      if (testMode !== route.endsWith("/run") || n.data.studioChannel !== (testMode ? "test" : "libtv")) {
        errors.push("生成通道与提交路径不一致");
        return req.abort();
      }
      calls.push([n.data.providerId, n.data.model, n.data.studioStyleTarget ?? n.data.studioVideoTarget].join("/"));
      await server.store.mutateCanvas(project.id, id, c => ({
        patch: { nodes: c.nodes.map(x => ({ ...x, data: {
          ...x.data, status: "completed" as const, outputAssets: [x.type === "video" ? video : picture],
        } })) }, meta: null,
      }));
      return reply({ jobId: "mock" });
    }
    if (route.endsWith("/run") || route.includes("/studio-libtv")) {
      errors.push("意外提交 " + route);
      return req.abort();
    }
    return req.continue();
  });
  const wait = (text: string) => page.waitForFunction(label =>
    document.querySelector<HTMLDialogElement>("dialog.mc")?.innerText.includes(label), {}, text);
  const click = async (text: string) => {
    const h = await page.waitForFunction(label =>
      [...document.querySelectorAll<HTMLButtonElement>("dialog.mc button")].find(b =>
        b.offsetWidth && !b.disabled && b.innerText.includes(label)), {}, text);
    await (await h.asElement()!.toElement("button")).click();
  };
  await page.goto(href, { waitUntil: "domcontentloaded" });
  await wait("母版工坊 · 引导模式");
  await click("人物照片");
  await click("生成同风格图");
  await wait("LibTV 暂停生成");
  assert.equal(await page.$eval(".prod-cart button.primary", el => (el as HTMLButtonElement).disabled), true);
  ready = true;
  await click("重新核对 LibTV 账号");
  await wait("本地模拟");
  await click("确认费用并生成 1 项");
  await wait("生成预览 · 待审核");
  assert.deepEqual(calls, ["libtv/doubao-seedream-5-5/hero"]);
  await click("生产中心 ·");
  await click("sig-dream · 测试模式");
  await wait("仅本次打开期间有效");
  assert.equal(await page.$$eval(".prod-log", nodes => nodes.length), 0);
  testMode = true;
  await click("人物照片");
  await click("生成同风格图");
  await wait("所选服务商可能收费");
  await click("确认费用并生成 1 项");
  await wait("仅供测试预览，不写入客户草稿");
  assert.equal(await page.$$eval(".prod-log button.primary", nodes => nodes.length), 0);
  assert.deepEqual(calls, ["libtv/doubao-seedream-5-5/hero", "native/old/hero"]);
  testMode = false;
  await click("生产中心 ·");
  await page.reload({ waitUntil: "domcontentloaded" });
  await wait("LibTV · 消耗积分");
  await wait("批量客户交付");
  await page.click(".mc-customers summary");
  await page.locator('[aria-label="粘贴客户名单"]').fill("甲公司｜初稿\n乙公司\t第二家\n甲公司｜年会");
  await click("加入清单");
  await page.locator('[aria-label="定制需求2"]').fill("品牌片");
  await click("创建 2 份草稿");
  await wait("批量体检 · 2");
  await click("批量体检 · 2");
  await wait("已体检 2 / 2 家");
  await wait("已通过");
  await click("专业工作台");
  await wait("母版工坊 · 专业工作台");
  await click("打开草稿");
  await wait("甲公司 · 定制");
  await click("出镜编排");
  const prompt = 'textarea[aria-label="本镜提示词"]';
  await page.waitForSelector(prompt);
  await page.$eval(prompt, el => (el as HTMLTextAreaElement).select());
  await page.keyboard.sendCharacter("@图片1 向甲公司挥手");
  await click("生产中心 ·");
  await click("核对待生成视频 · 1");
  await click("确认费用并生成 1 项");
  await click("验收通过");
  await click("生产中心 ·");
  await click("返回客户清单");
  await wait("已验收 1 · 复用 0");
  await wait("已验收 0 · 复用 1");
  await wait("1 / 1 项");
  await page.$eval(".mc-customers", el => el.scrollIntoView());
  await click("本地合成 · 2");
  await wait("已合成 2 / 2 家");
  await page.waitForFunction(() => document.querySelectorAll(".mc-customers a[download]").length === 2);
  const customers = await page.evaluate(k => JSON.parse(localStorage.getItem(k + ".session")!).customerRows, key);
  assert.deepEqual(customers.map((c: { name: string }) => c.name), ["甲公司", "乙公司"]);
  assert.notEqual(customers[0].id, customers[1].id);
  for (const [index, c] of customers.entries()) {
    const [draft, final] = await page.evaluate(k => [JSON.parse(localStorage.getItem(k)!),
      JSON.parse(localStorage.getItem(k + ".final")!)], draftStorageKey(project.id, c.id));
    assert.equal(draft.company, c.name);
    assert.equal(draft.intro, index ? "品牌片" : "年会");
    const file = await server.store.resolveAssetAbsolutePath(project.id, final.asset.relativePath);
    const result = await probeMedia(file);
    assert.ok(result.durationSec! > 0);
    assert.equal(result.height, 1080);
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await wait("已合成 2 / 2 家");
  await page.$eval(".mc-customers", el => el.scrollIntoView());
  if (process.env.OPENTV_TEST_ARTIFACTS) await page.screenshot({ path: path.join(process.env.OPENTV_TEST_ARTIFACTS, "delivery.png") });
  assert.ok(await page.$eval(".mh-strip button", el => el.scrollHeight <= el.clientHeight + 1), "时间线镜头卡片应完整显示");
  await click("打开草稿");
  await wait("甲公司 · 定制");
  await click("生产中心 ·");
  await click("返回客户清单");
  await wait("已合成 2 / 2 家");
  assert.deepEqual(calls, ["libtv/doubao-seedream-5-5/hero", "native/old/hero", "libtv/magi-2/shot"]);
  assert.deepEqual(errors, []);
});
