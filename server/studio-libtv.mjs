import {registerMedia} from "./studio-media.mjs";
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { access, readdir, readFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";

async function nvmBinDirs() {
  try {
    const base = join(homedir(), ".nvm", "versions", "node");
    const versions = (await readdir(base)).sort().reverse();
    return versions.slice(0, 3).map((v) => join(base, v, "bin"));
  } catch {
    return [];
  }
}

async function binPath() {
  const dirs = [
    dirname(process.execPath),
    join(homedir(), ".npm-global/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...(await nvmBinDirs()),
    "/usr/bin",
    "/bin",
    ...(process.env.PATH ? process.env.PATH.split(":") : []),
  ];
  return [...new Set(dirs.filter(Boolean))].join(":");
}

async function resolveNpxBin(pathEnv) {
  const candidates = [
    "/opt/homebrew/bin/npx",
    "/usr/local/bin/npx",
    join(homedir(), ".npm-global/bin/npx"),
    ...pathEnv.split(":").map((d) => join(d, "npx")),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      /* continue */
    }
  }
  return "npx";
}

async function hasMcpRemoteToken() {
  try {
    const root = join(homedir(), ".mcp-auth");
    const entries = await readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith("mcp-remote")) continue;
      const dir = join(root, entry.name);
      const files = await readdir(dir).catch(() => []);
      for (const file of files) {
        if (!file.endsWith("_tokens.json")) continue;
        try {
          const parsed = JSON.parse(await readFile(join(dir, file), "utf8"));
          if (parsed && (parsed.access_token || parsed.refresh_token)) return true;
        } catch {
          /* ignore corrupted token file */
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function connectMcpRemote({ allowAuth = false, initTimeoutMs = 20000 } = {}) {
  const pathEnv = await binPath();
  const npxBin = await resolveNpxBin(pathEnv);
  const args = ["-y", "mcp-remote", "https://mcp.liblib.tv/mcp", "--transport", "http-only"];
  if (allowAuth) args.push("--auth-timeout", "180");
  const child = spawn(npxBin, args, {
    cwd: homedir(),
    env: { ...process.env, PATH: pathEnv },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map();
  let seq = 0;
  const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
  const fail = () => {
    for (const f of pending.values())
      f({ error: { message: "LibTV MCP 连接中断" } });
    pending.clear();
  };
  child.on("error", fail);
  child.on("exit", fail);
  child.stdin.on("error", fail);
  const close = () => {
    child.stdin.end();
    child.kill();
  };
  createInterface({ input: child.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id != null && pending.has(msg.id)) pending.get(msg.id)(msg);
  });
  function request(method, params, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error("LibTV 请求超时，请核对状态"));
      }, timeoutMs);
      pending.set(id, (r) => {
        clearTimeout(timer);
        pending.delete(id);
        if (r.error) reject(Error(r.error.message || "LibTV 请求失败"));
        else resolve(r.result);
      });
      send({ jsonrpc: "2.0", id, method, params });
    });
  }
  try {
    await request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "sig_dream", version: "1.0.0" },
    }, allowAuth ? Math.max(initTimeoutMs, 180000) : initTimeoutMs);
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    async function call(tool, args = {}) {
      const r = await request("tools/call", { name: tool, arguments: args }, 900000);
      if (r.isError)
        throw Error(r.content?.[0]?.text?.slice(0, 300) || "LibTV 请求未完成");
      if (r.structuredContent) return r.structuredContent;
      return JSON.parse(r.content[0].text);
    }
    return {
      call,
      close,
      tools: async () => (await request("tools/list", {}, 20000)).tools,
    };
  } catch (e) {
    close();
    throw e;
  }
}
async function connectCodex() {
  const pathEnv = await binPath();
  const child = spawn("codex", ["app-server"], {
    cwd: homedir(),
    env: {
      ...process.env,
      PATH: pathEnv,
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map();
  let seq = 0;
  const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
  const fail = () => {
    for (const f of pending.values())
      f({ error: { message: "Codex MCP 连接中断" } });
    pending.clear();
  };
  child.on("error", fail);
  child.on("exit", fail);
  child.stdin.on("error", fail);
  const close = () => {
    child.stdin.end();
    child.kill();
  };
  createInterface({ input: child.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.method) {
      if (msg.id != null)
        send({
          id: msg.id,
          error: { code: -32601, message: "Interactive request unavailable" },
        });
      return;
    }
    pending.get(msg.id)?.(msg);
  });
  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(
        () => {
          pending.delete(id);
          reject(Error("LibTV 请求超时，请核对状态"));
        },
        method === "mcpServer/tool/call" ? 900000 : 45000,
      );
      pending.set(id, (r) => {
        clearTimeout(timer);
        pending.delete(id);
        if (r.error) reject(Error(r.error.message));
        else resolve(r.result);
      });
      send({ id, method, params });
    });
  }
  try {
    await request("initialize", {
      clientInfo: { name: "sig_dream", version: "1.0.0" },
      capabilities: { experimentalApi: true },
    });
    send({ method: "initialized", params: {} });
    const { thread } = await request("thread/start", {
      ephemeral: true,
      cwd: homedir(),
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    async function call(tool, args = {}) {
      const r = await request("mcpServer/tool/call", {
        threadId: thread.id,
        server: "libtv",
        tool,
        arguments: args,
      });
      if (r.isError)
        throw Error(r.content?.[0]?.text?.slice(0, 300) || "LibTV 请求未完成");
      if (r.structuredContent) return r.structuredContent;
      return JSON.parse(r.content[0].text);
    }
    return {
      call,
      close,
      tools: async () =>
        (
          await request("mcpServerStatus/list", {
            threadId: thread.id,
            serverName: "libtv",
          })
        ).data.find((x) => x.name === "libtv")?.tools,
    };
  } catch (e) {
    close();
    throw e;
  }
}
export async function connect() {
  if (await hasMcpRemoteToken()) {
    try {
      return await connectMcpRemote();
    } catch {
      /* Fall back to Codex app-server if mcp-remote is unavailable. */
    }
  }
  try {
    return await connectCodex();
  } catch {
    throw Error("LibTV 尚未授权或登录已过期，请点击「一键授权登录 LibTV」完成浏览器登录后再重新核对。");
  }
}
import { createHash, randomUUID } from "node:crypto";
import { studioModels as models, libVideoProblem } from "../shared/studio-channel.ts";
import { referenceProblems } from "../shared/studio-preflight.ts";
import { setTimeout as pause } from "node:timers/promises";
const imagePath = /^assets\/(?:images|characters)\/[^/\\]+\.(png|webp|jpe?g)$/i;
const identity = (d) =>
  [d.identity.userId, d.identity.activeAccountId, d.identity.activeTeamId].join(
    "/",
  );
async function doctor(c, recovery = false) {
  const d = await c.call("doctor");
  if (
    d.status !== "ready" ||
    (!recovery && !d.executionAdmission?.canvasRun) ||
    !d.identity?.userId
  )
    throw Error("LibTV 未连接或暂停生成，请检查 Codex 中的 LibTV 授权");
  return d;
}
function safeUrl(raw) {
  const u = new URL(raw);
  if (
    u.protocol !== "https:" ||
    !/(^|\.)(liblib\.tv|liblib\.art|liblibai\.cloud|liblib\.cloud|liblibai\.com|aliyuncs\.com|libtv\.ai|volces\.com|byteimg\.com|myqcloud\.com|liblibai\.cc|liblibai\.net|liblib\.cc|liblibai\.art|liblib\.ai|libtv\.com|libtv\.cc|liblib\.com|liblibai\.cn|libtv\.cn|liblibai\.io|liblib\.cn)$/i.test(
      u.hostname,
    )
  )
    throw Error("LibTV 媒体域名待核验 " + u.hostname);
  return u;
}
export function validateMedia(n) {
  const d = n.data,
    video = n.type === "video",
    a = d.inputAssets;
  if (
    d.providerId !== "libtv" ||
    (d.studioChannel != null && d.studioChannel !== "libtv") ||
    !Object.hasOwn(models, n.type) ||
    models[n.type] !== d.model ||
    !d.prompt?.trim() ||
    !Array.isArray(a) || !a.length ||
    a.some((x) => x.kind !== "image")
  )
    throw Error("不完整的 LibTV 任务");
  if (video) {
    const problem = libVideoProblem(d.durationSec, d.aspectRatio, d.prompt) ??
      referenceProblems(d.prompt, a.length)[0];
    if (problem || d.resolution !== "1080p") throw Error(problem || "MAGI-2 仅支持 1080p");
  }
}
function keyOf(r) {
  return (
    r.operationResult?.subjectNodeId ?? r.plan?.nodeId ?? r.artifacts?.[0]?.node_key ?? r.nodeId ??
    r.node_id ??
    r.node?.id ??
    r.result?.nodeId ??
    r.result?.node?.id
  );
}
async function upload(c, projectId, file, key, signal) {
  const bytes = await readFile(file);
  const ticket = await c.call("upload_ticket", {
    file_name: "reference." + file.split(".").pop(),
    file_size: bytes.length,
    projectId,
  });
  const parts =
    ticket.parts ?? ticket.part_urls ?? ticket.urls ?? ticket.upload_urls;
  if (ticket.originAllowed !== true) throw Error("LibTV 未允许上传来源，已停止");
  if (!parts?.length || !ticket.path || !(ticket.uploadId ?? ticket.upload_id))
    throw Error("LibTV 上传凭据格式不匹配，已停止");
  const defaultPartSize =
    parts.length === 1
      ? bytes.length
      : Math.ceil(bytes.length / (5 * 1024 * 1024)) === parts.length
        ? 5 * 1024 * 1024
        : Math.ceil(bytes.length / parts.length);
  let offset = 0;
  for (const p of parts) {
    signal?.throwIfAborted();
    const length =
      p.size ??
      p.partSize ??
      p.part_size ??
      ticket.partSize ??
      ticket.part_size ??
      defaultPartSize;
    if (!length) throw Error("缺少上传分片长度");
    const end = Math.min(bytes.length, offset + Number(length));
    const r = await fetch(safeUrl(p.url ?? p.uploadUrl ?? p.upload_url ?? p.signedUrl ?? p.signed_url ?? p), {
      method: "PUT",
      body: bytes.subarray(offset, end),
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
    });
    if (!r.ok) throw Error("LibTV 上传失败 " + r.status);
    offset = end;
  }
  if (offset !== bytes.length) throw Error("图片上传不完整");
  signal?.throwIfAborted();
  const complete = await c.call("upload_complete", {
    path: ticket.path,
    upload_id: ticket.uploadId ?? ticket.upload_id,
  });
  const fileRef = complete.file_ref ?? complete.fileRef;
  if (!fileRef) throw Error("未返回图片凭据");
  signal?.throwIfAborted();
  const uploadHash = createHash("sha256").update(key + ":" + fileRef).digest("hex");
  const uploadArgs = {
    projectId,
    name: "参考 " + uploadHash.slice(0, 8),
    mediaType: "image",
    fileRef,
    idempotencyKey: "up-" + uploadHash.slice(0, 24),
  };
  let result = await c.call("upload_media", uploadArgs);
  for (let i = 0; i < 30 && result.status === "review_pending"; i++) {
    await pause(2000, undefined, { signal });
    result = await c.call("upload_media", uploadArgs);
  }
  if (result.status !== "completed" || (result.projectId && result.projectId !== projectId))
    throw Error(result.status === "review_rejected" ? "LibTV 参考图审核未通过" : "LibTV 参考图尚未确认，未生成");
  const id = keyOf(result);
  if (!id) throw Error("未返回参考节点");
  return id;
}
function mediaUrl(obj, kind) {
  if (!obj || typeof obj !== "object") return;
  for (const key of [
    kind + "Url",
    kind + "_url",
    "originUrl",
    "originalUrl",
    "downloadUrl",
    "fileUrl",
    "url",
    "src",
  ]) {
    const u = Array.isArray(obj[key]) ? obj[key][0] : obj[key];
    if (
      typeof u === "string" &&
      u.startsWith("https://") &&
      (kind !== "video" || !/[.](webp|png|jpg)(\?|$)/i.test(u))
    )
      return u;
  }
  for (const k of [
    "result",
    "output",
    "outputs",
    "media",
    "resource",
    "resources",
    "files",
    "node",
    "data",
    "content",
    kind,
    kind + "s",
    "urls",
  ]) {
    const x = obj[k];
    if (!x) continue;
    for (const child of Array.isArray(x) ? x : [x]) {
      const url =
        typeof child === "string" && child.startsWith("https://")
          ? child
          : mediaUrl(child, kind);
      if (url) return url;
    }
  }
}
export async function executeMedia(
  c,
  store,
  projectId,
  remote,
  n,
  files,
  cache,
  patch,
  signal,
) {
  validateMedia(n);
  if (files.length !== n.data.inputAssets.length) throw Error("参考图数量不匹配");
  const d = n.data,
    video = n.type === "video",
    refs = [];
  for (const file of files) {
    signal?.throwIfAborted();
    if (!cache.has(file))
      cache.set(
        file,
        await upload(c, remote, file, "ref-" + n.id + "-" + refs.length, signal),
      );
    refs.push(cache.get(file));
  }
  const common = {
    projectId: remote,
    name: d.label,
    idempotencyKey: "studio-" + n.id,
    model: d.model,
    run: true,
    prompt: d.prompt.replace(
      /(?:[@＠]\s*(?:图片?|image)\s*|(?<![\dA-Za-z])图片?(?=\d+(?:[（(：:】、，,。.\s]|$)))(\d+)/gi,
      (s, i) => refs[i - 1] ? "{{Node " + refs[i - 1] + "}}" : s,
    ),
  };
  const params = { count: 1, ratio: d.aspectRatio || "16:9" };
  // Once dispatched, finish collecting this result even when the user pauses.
  signal?.throwIfAborted();
  await patch({ studioSubmitted: true, studioRemote: remote, status: "running" });
  if (signal?.aborted) {
    await patch({ studioSubmitted: false, status: "idle" });
    signal.throwIfAborted();
  }
  const r = await c.call(
    video ? "generate_video" : "create_node",
    video
      ? {
          ...common,
          intent: "reference",
          referenceImageNodes: refs,
          params: { ...params, resolution: "1080p", duration: d.durationSec },
        }
      : { ...common, left: refs, nodeType: "image", params },
  );
  const task = taskId(r);
  const id = keyOf(r);
  await patch({ studioTask: task, studioNode: id });
  return collectMedia(c, store, projectId, remote, n, r, task, id, true, patch);
}

// A canvas operation id is not a generation receipt.
const taskId = r => [r.task_id, r.taskId, r.task?.id, r.generation?.task_id,
  r.operationResult?.task_id, r.operationResult?.taskId].find(id => id && !String(id).startsWith("cop_"));

async function collectMedia(c, store, projectId, remote, n, result, task, id, wait, patch) {
  const video = n.type === "video";
  for (let i = 0; ; i++) {
    const status = String(result.outcome ?? result.status ?? result.state ?? result.task?.status ?? "").toLowerCase();
    if (["failed", "cancelled", "error", "canceled", "rejected"].includes(status))
      throw Object.assign(Error("LibTV 任务失败 " + (task ?? "")), { terminal: true });
    if (["conflict", "unconfirmed"].includes(result.canvasBinding))
      throw Error("LibTV 节点绑定待核对");
    if (["completed", "success", "succeeded", "done"].includes(status) ||
        !task || String(task).startsWith("cop_")) break;
    if (i >= (wait ? 360 : 1)) throw Error("LibTV 仍在处理，请稍后核对");
    if (i) await pause(5000);
    result = await c.call("task_status", { task_id: task, project_id: remote });
  }
  const node = id ?? keyOf(result);
  if (!node) throw Error("未获取生成节点，请核对 LibTV");
  if (!id && patch) await patch({ studioNode: node });
  const verified = await c.call("read_node", { projectId: remote, node });
  if ((verified.node?.id && verified.node.id !== node) ||
      (verified.projectId && verified.projectId !== remote))
    throw Error("LibTV 返回的节点与任务不匹配");
  const url =
    mediaUrl(result.result ?? result.output, n.type) ??
    mediaUrl(verified.node?.data ?? verified, n.type);
  if (!url) throw Error("LibTV 结果待核对");
  const response = await fetch(safeUrl(url), {
    redirect: "error",
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) throw Error("LibTV 取回文件失败");
  const buffer = Buffer.from(await response.arrayBuffer());
  const type =
    buffer.toString("ascii", 4, 8) === "ftyp"
      ? "mp4"
      : buffer[0] === 137 && buffer[1] === 80
        ? "png"
        : buffer[0] === 255 && buffer[1] === 216
          ? "jpg"
          : buffer.toString("ascii", 8, 12) === "WEBP"
            ? "webp"
            : "";
  if (!type || video !== (type === "mp4")) throw Error("LibTV 文件类型不符");
  return store.saveAssetBuffer(projectId, {
    buffer,
    filename: "studio-" + n.id + "." + type,
    kind: n.type,
    source: "generated",
    model: n.data.model,
    mimeType: n.type + "/" + (type === "jpg" ? "jpeg" : type),
  });
}
function accountKey(d) {
  return createHash("sha256").update(identity(d)).digest("hex");
}

function errorMessage(e) {
  return String(e.message).replace(/https?:\/\/\S+/g, "[链接]").slice(0, 240);
}

export function registerStudio(api, store, jobs, canReadProject, openClient = connect) {
  registerMedia(api,store,canReadProject);
  api.post("/projects/:id/studio-study", async c => {
    const id = c.req.param("id");
    if (!canReadProject(c,id)) return c.notFound();
    const {path,kind} = await c.req.json();
    if (typeof path !== "string" || !imagePath.test(path)
        || !["style","photo"].includes(kind)) return c.json({error:"请选择项目图片"},400);
    const file = await store.resolveAssetAbsolutePath(id,path);
    let notes = {};
    try {
      const book = JSON.parse(await readFile(join(homedir(),".config/sig-dream/role-notes.json"),"utf8"));
      notes = book[id]?.[path]?.[kind] ?? {};
    } catch { /* Visual notes are optional. */ }
    try {
      const tool = fileURLToPath(new URL("../server/studio-vision",import.meta.url));
      const {stdout} = await promisify(execFile)(tool,[file,kind],{timeout:15000});
      return c.json({...notes,text:stdout.trim()});
    } catch { return c.json({...notes,text:"",unavailable:true}); }
  });
  const tokens = new Map();
  const inFlight = new Set();
  api.post("/projects/:id/canvases/:cid/studio-libtv/recheck", async c => {
    const projectId = c.req.param("id"), canvasId = c.req.param("cid");
    if (!canReadProject(c, projectId)) return c.notFound();
    const { nodeId } = await c.req.json();
    const lock = JSON.stringify([projectId, canvasId]);
    if (inFlight.has(lock)) return c.json({ error: "本批仍在回读，请稍后核对" }, 409);
    inFlight.add(lock);
    try {
      const doc = await store.getCanvas(projectId, canvasId);
      const n = doc.nodes.find(x => x.id === nodeId);
      const d = n?.data;
      if (d?.providerId !== "libtv" || !d.studioSubmitted || !d.studioRemote ||
          (!d.studioTask && !d.studioNode) || d.status === "completed" ||
          (d.status === "error" && !d.studioUncertain)) {
        return c.json({ error: "没有可回读的原任务编号，请在 LibTV 核对，勿重复提交" }, 409);
      }
      const client = await openClient();
      try {
        const who = accountKey(await doctor(client, true));
        if (d.studioAccount && d.studioAccount !== who)
          return c.json({ error: "请切回原 LibTV 账号核对" }, 403);
        await client.call("target_project", { projectId: d.studioRemote, openInBrowser: false });
        let update;
        try {
          const asset = await collectMedia(client, store, projectId, d.studioRemote, n,
            {}, d.studioTask, d.studioNode, false);
          update = { status: "completed", outputAssets: [asset], studioUncertain: false, errorMessage: undefined };
        } catch (e) {
          if (!e.terminal) return c.json({ error: errorMessage(e) }, 409);
          update = { status: "error", studioUncertain: false, errorMessage: errorMessage(e) };
        }
        await store.mutateCanvas(projectId, canvasId, latest => {
          if (latest.revision !== doc.revision) throw Error("画布已变更，请重新核对");
          return { patch: { nodes: latest.nodes.map(x => x.id === nodeId ?
            { ...x, data: { ...x.data, ...update } } : x) }, meta: null };
        });
        return c.json({ ok: true });
      } finally {
        client.close();
      }
    } finally {
      inFlight.delete(lock);
    }
  });
  api.post("/projects/:id/studio-libtv/check", async (c) => {
    const id = c.req.param("id");
    if (!canReadProject(c, id)) return c.notFound();
    let client;
    try {
      client = await openClient();
      const d = await doctor(client);
      const token = randomUUID();
      for (const [k, t] of tokens) if (t.until < Date.now()) tokens.delete(k);
      tokens.set(token, { id, who: accountKey(d), until: Date.now() + 600000 });
      return c.json({ token, account: d.identity.nickname || String(d.identity.userId), team: d.identity.activeTeamId });
    } catch (e) {
      return c.json({ error: errorMessage(e) }, 401);
    } finally {
      client?.close();
    }
  });
  api.post("/projects/:id/studio-libtv/login", async (c) => {
    const id = c.req.param("id");
    if (!canReadProject(c, id)) return c.notFound();
    let client;
    try {
      client = await connectMcpRemote({ allowAuth: true, initTimeoutMs: 180000 });
      const d = await doctor(client);
      const token = randomUUID();
      for (const [k, t] of tokens) if (t.until < Date.now()) tokens.delete(k);
      tokens.set(token, { id, who: accountKey(d), until: Date.now() + 600000 });
      return c.json({ token, account: d.identity.nickname || String(d.identity.userId), team: d.identity.activeTeamId });
    } catch (e) {
      return c.json({ error: errorMessage(e) || "LibTV 授权未完成，请在浏览器完成登录后重试。" }, 401);
    } finally {
      client?.close();
    }
  });
  api.post("/projects/:id/canvases/:cid/studio-libtv", async (c) => {
    const projectId = c.req.param("id"),
      canvasId = c.req.param("cid");
    const { token, revision } = await c.req.json();
    const auth = tokens.get(token);
    if (
      !auth ||
      auth.id !== projectId ||
      auth.until < Date.now() ||
      !canReadProject(c, projectId)
    )
      return c.json({ error: "请重新核对 LibTV 账号" }, 403);
    tokens.delete(token);
    const doc = await store.getCanvas(projectId, canvasId);
    if (
      !revision ||
      revision !== doc.revision ||
      !doc.nodes.length ||
      doc.nodes.some((n) => n.data.status !== "idle" || n.data.studioSubmitted)
    )
      return c.json({ error: "批次已变更，请重新核对" }, 409);
    const files = new Map();
    for (const n of doc.nodes) {
      try { validateMedia(n); }
      catch (e) { return c.json({ error: errorMessage(e) }, 400); }
      const paths = [];
      for (const a of n.data.inputAssets) {
        const owner = a.sourceProjectId ?? projectId;
        if (
          !canReadProject(c, owner) ||
          !imagePath.test(a.relativePath)
        )
          return c.json({ error: "只支持本项目可读图片" }, 400);
        paths.push(await store.resolveAssetAbsolutePath(owner, a.relativePath));
      }
      files.set(n.id, paths);
    }
    const lock = JSON.stringify([projectId, canvasId]);
    if (inFlight.has(lock)) return c.json({ error: "本批已在处理，请勿重复提交" }, 409);
    inFlight.add(lock);
    return jobs.run(
      c,
      { kind: "workflow", projectId, canvasId, cancellable: true, message: "母版工坊 · LibTV",
        dispose: async () => { inFlight.delete(lock); } },
      async ({ signal, progress }) => {
        progress(1, "正在核对 LibTV 账号");
        const client = await openClient();
        try {
          if (accountKey(await doctor(client)) !== auth.who)
            throw Error("LibTV 账号已切换，未提交");
          for (const model of new Set(doc.nodes.map((n) => n.data.model))) {
            const found = await client.call("search_models", {
              action: "search",
              query: model === "magi-2" ? "magi" : "seedream",
            });
            if (!found.matches?.some((m) => m.modelId === model))
              throw Error("LibTV 模型不可用");
            const contract = (await client.call("get_model", { model }))
              .inputContract;
            if (
              contract?.model !== model ||
              !contract.parameterSchemas[
                model === "magi-2" ? "reference" : "generate"
              ]
            )
              throw Error("LibTV 模型契约已变化");
          }
          signal.throwIfAborted();
          if ((await store.getCanvas(projectId, canvasId)).revision !== revision)
            throw Error("画布已变更，请重新核对");
          const p = await client.call("create_project", {
            name: "母版工坊 · " + canvasId,
            idempotencyKey: "project-" + doc.nodes[0].id,
            openInBrowser: false,
          });
          const remote = p.projectId ?? p.project?.id ?? p.project_id ?? p.id;
          if (!remote) throw Error("LibTV 项目创建未确认");
          await client.call("target_project", {
            projectId: remote,
            openInBrowser: false,
          });
          const cache = new Map();
          let expectedRevision = revision;
          for (const [index, n] of doc.nodes.entries()) {
            signal.throwIfAborted();
            progress(Math.floor(index * 100 / doc.nodes.length), "母版工坊 · " + (index + 1) + " / " + doc.nodes.length);
            let sent = false;
            const patch = async (data) => {
              if (data.studioSubmitted && accountKey(await doctor(client)) !== auth.who)
                throw Error("LibTV 账号已切换，后续任务已停止");
              if (data.studioSubmitted !== undefined) {
                data.studioAccount = auth.who;
              }
              const updated = await store.mutateCanvas(projectId, canvasId, (c) => {
                // Uploads can take minutes. Abort before charging if the
                // reviewed canvas changed, but preserve receipts once sent.
                if (!sent && c.revision !== expectedRevision)
                  throw Error("画布已变更，请重新核对");
                return {
                  patch: {
                    nodes: c.nodes.map((x) =>
                      x.id === n.id ? { ...x, data: { ...x.data, ...data } } : x,
                    ),
                  },
                  meta: c.revision !== expectedRevision,
                };
              });
              if (!updated.meta) expectedRevision = updated.canvas.revision;
              if (data.studioSubmitted !== undefined) sent = data.studioSubmitted;
            };
            try {
              if (index && accountKey(await doctor(client)) !== auth.who)
                throw Error("LibTV 账号已切换，后续任务已停止");
              await patch({ status: "waiting" });
              const asset = await executeMedia(
                client,
                store,
                projectId,
                remote,
                n,
                files.get(n.id),
                cache,
                patch,
                signal,
              );
              await patch({ status: "completed", outputAssets: [asset] });
            } catch (e) {
              if (!sent && signal.aborted) {
                await patch({ status: "idle" });
                throw e;
              }
              await patch({
                status: "error",
                studioUncertain: sent && !e.terminal,
                errorMessage:
                  (sent && !e.terminal ? "请先核对 LibTV，勿重复提交。" : "") +
                  errorMessage(e),
              });
              // Stop the remaining dispatch on a lost receipt, account issue or
              // rejected input. Only an explicit terminal failure can continue.
              if (!e.terminal) throw Error(errorMessage(e));
            }
          }
          return { ok: true };
        } finally {
          client.close();
        }
      },
    );
  });
}
