import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { VALID_PNG_BUFFER } from "./fixtures/media.ts";
import { createServer } from "./fixtures/server.ts";
import { launchBrowser } from "./helpers/browser.ts";
import { buildWorkspacePath } from "../web/src/router/paths.ts";
import { draftStorageKey } from "../web/src/components/chrome/custom-studio/studioStorage.ts";
import type { Custom } from "../shared/master-custom.ts";

test("工坊改配、保留、缺图跳转与补图、逐条替换及刷新恢复，全程无生成", {
  skip: !process.env.CHROME_PATH || !existsSync("web/dist/index.html"),
  timeout: 60_000,
}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-recast-"));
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
  const { project } = await server.store.createProject({ name: "换人测试" });
  const picture = await server.store.saveAssetBuffer(project.id, {
    kind: "image", filename: "actor.png", buffer: VALID_PNG_BUFFER,
  });
  const file = path.join(root, "repaired.png");
  await writeFile(file, VALID_PNG_BUFFER);
  const canvas = await server.store.createCanvas(project.id, {
    name: "造型映射",
    nodes: [
      ...["张三", "李四", "古装", "战甲", "西装"].map((label, j) => ({
        id: "p" + j, type: "image" as const, position: { x: 0, y: j * 350 },
        data: {
          nodeType: "image" as const, label, status: "completed" as const, outputAssets: [picture],
          studioItem: j < 2 ? { kind: "角色" } : { kind: "造型", owner: j === 4 ? "p1" : "p0" },
        },
      })),
      ...["shot", "fixed"].map((id, j) => ({
        id, type: "video" as const, position: { x: 550, y: j * 450 },
        data: {
          nodeType: "video" as const, status: "idle" as const, durationSec: 8, label: "镜头 " + (j + 1),
          prompt: j ? "张三走进门" : "欢迎来到远洋物流有限责任公司，张三挥手，KAI 和 KAITO。",
          studioForms: { p0: {
            from: j ? "p0" : "p2", to: j ? "p0" : "p3", start: 1, end: 4, method: "自然变身",
          } },
        },
      })),
    ],
    edges: ["p2", "p3", "p0"].map((source, j) => ({
      id: "edge" + j, source, target: j === 2 ? "fixed" : "shot",
    })),
  });
  const { url } = await server.listen(0, "127.0.0.1");
  const key = draftStorageKey(project.id, canvas.id);
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error)));
  await page.setRequestInterception(true);
  page.on("request", request => {
    const target = new URL(request.url());
    if (target.protocol.startsWith("http") && target.origin !== new URL(url).origin) return request.abort();
    if (/\/(?:run|run-review|studio-libtv)(?:\/|$)/.test(target.pathname)) {
      errors.push("意外生成请求 " + target.pathname);
      return request.abort();
    }
    return request.continue();
  });
  page.setDefaultTimeout(9000);
  const click = async (text: string) => {
    const b = await page.waitForFunction(label =>
      [...document.querySelectorAll<HTMLButtonElement>("dialog.mc button")].find(el =>
        el.offsetWidth && !el.disabled && el.innerText.includes(label)), {}, text);
    await (await b.asElement()!.toElement("button")).click();
  };
  const read = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)!) as Custom, key);
  const screenshot = async (name: string) => {
    if (process.env.OPENTV_TEST_ARTIFACTS) {
      await page.screenshot({ path: path.join(process.env.OPENTV_TEST_ARTIFACTS, name + ".png") });
    }
  };
  await page.setViewport({ width: 1440, height: 960 });
  await page.goto(url + buildWorkspacePath(project.id, "canvas", canvas.id) + "?studio=1", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("dialog.mc[open] .mc-two input[list]");
  assert.equal((await read()).original, "远洋物流有限责任公司");
  await page.locator(".mc-columns .mc-two label:last-child input").fill("星桥");
  await click("添加替换规则");
  await page.locator(".st-rule label:first-child input").fill("KAI");
  await page.locator(".st-rule label:nth-child(2) input").fill("小凯");
  await page.click(".st-changes summary");
  assert.deepEqual(await page.$$eval(".st-change ins", els => els.map(el => el.textContent)), ["星桥", "小凯"]);
  await screenshot("rules");
  await click("角色库");
  await click("张三");
  assert.ok(await page.$eval("dialog.mc", el => !el.closest(".otv-row2-inner")), "母版工坊弹窗不应嵌套在顶栏容器内");
  assert.ok(await page.$$eval(".mh-parts button", buttons => {
    if (!buttons.length) return false;
    const rects = buttons.map(b => b.getBoundingClientRect());
    return buttons.every((b, i) =>
      getComputedStyle(b).flexShrink === "0" &&
      b.scrollWidth <= b.clientWidth + 1 &&
      b.scrollHeight <= b.clientHeight + 1 &&
      (i === 0 || rects[i].left >= rects[i - 1].right - 1)
    );
  }), "本镜素材卡片不应挤压、重叠或溢出");
  assert.ok(await page.$$eval(".st-assets button", buttons =>
    buttons.length && buttons.every(b => b.scrollHeight <= b.clientHeight + 1)), "角色卡片的图片和名称应完整显示");
  assert.ok(await page.$eval(".st-photo-picker", el => el.clientHeight > 100), "补图槽不应裁切使用图");
  await page.select(".st-recast > label select", "p1");
  await page.waitForSelector(".st-map-row[data-missing]");
  assert.equal((await page.$$(".st-map-row")).length, 3);
  const [inline] = await Promise.all([page.waitForFileChooser(), page.click('[aria-label="为古装补图"]')]);
  await inline.accept([file]);
  await page.waitForFunction(() => document.querySelectorAll(".st-map-row[data-missing]").length === 1);
  assert.equal(Object.values((await read()).items!).find(i => i.name === "古装")?.art?.kind, "image");
  const select = (label: string, value: string) => page.select('[aria-label="' + label + ' 的目标形态"]', value);
  await select("基础形象", "id:p0");
  await select("古装", "id:p4");
  await select("战甲", "id:p3");
  await page.waitForSelector(".st-recast [role=alert]");
  assert.ok(await page.$eval(".st-recast button.primary", b => (b as HTMLButtonElement).disabled));
  await select("战甲", "new");
  await page.$eval(".st-recast", el => el.scrollIntoView({ block: "center" }));
  await screenshot("mapping");
  await page.setViewport({ width: 740, height: 900 });
  await page.$eval(".st-recast", el => el.scrollIntoView({ block: "center" }));
  assert.ok(await page.$$eval(".st-map-row", rows => rows.every(el => el.scrollWidth <= el.clientWidth + 1)));
  await screenshot("narrow");
  await click("应用映射 · 1 镜");
  await page.waitForSelector(".mc-line .st-repair");
  const draft = await read();
  const slot = draft.refs!.shot[1];
  assert.deepEqual(draft.refs!.shot, ["p4", slot]);
  assert.equal(draft.refs!.fixed, undefined);
  assert.equal(draft.forms!.shot.p1.to, slot);
  assert.equal(draft.items![slot].owner, "p1");
  assert.equal(draft.items![slot].art, undefined);
  await page.setViewport({ width: 1440, height: 960 });
  await click("生成前预览");
  await page.waitForSelector("footer button.primary:disabled");
  await click("去补图");
  assert.match(await page.$eval(".st-grid article h4", el => el.textContent), /战甲/);
  const [picker] = await Promise.all([page.waitForFileChooser(), click("直接换图")]);
  await picker.accept([file]);
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)!).items[JSON.parse(localStorage.getItem(k)!).refs.shot[1]].art, {}, key);
  await click("生成前预览");
  await page.waitForSelector("dialog.mc footer button.primary:not(:disabled)");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("dialog.mc[open] .st-changes summary");
  assert.deepEqual((await read()).textRules, [{ from: "KAI", to: "小凯" }]);
  assert.equal((await read()).items![slot].art?.kind, "image");
  assert.deepEqual(await page.$$eval(".st-change ins", els => els.map(el => el.textContent)), ["星桥", "李四", "小凯"]);
  await click("创建同款画布");
  await page.waitForSelector("dialog.mc", { hidden: true });
  const ref = (await server.store.listCanvases(project.id)).find(c => c.name === "星桥");
  assert.ok(ref && ref.id !== canvas.id);
  const saved = await server.store.getCanvas(project.id, ref.id);
  assert.deepEqual(saved.edges.filter(e => e.target === "shot").map(e => e.source), ["p4", slot]);
  assert.equal(saved.nodes.find(n => n.id === slot)?.data.outputAssets?.[0].kind, "image");
  assert.match(saved.nodes.find(n => n.id === "shot")!.data.prompt!, /欢迎来到星桥，李四挥手，小凯 和 KAITO。/);
  assert.match(saved.nodes.find(n => n.id === "fixed")!.data.prompt!, /^张三走进门/);
  const original = await server.store.getCanvas(project.id, canvas.id);
  assert.deepEqual(original.edges, canvas.edges);
  assert.equal(original.nodes.find(n => n.id === "shot")!.data.prompt, canvas.nodes.find(n => n.id === "shot")!.data.prompt);
  assert.deepEqual(errors, []);
});
