import { useEffect, useState } from "react";
import { customerProgress, mergeCustomers, type FinalCut, type ImageCheck } from "@shared/studio-delivery";
import type { Version } from "@shared/studio-production";
import type { CanvasDocument, WorkflowJob } from "@shared/types";
import { api } from "../../../api/client";
import { buildWorkspacePath } from "../../../router/paths";
import { FileUploadControl, StudioButton } from "./StudioControls";
import { draftStorageKey, readStudioJson, restoreDraft, writeStudioJson } from "./studioStorage";
import type { CustomStudioController } from "./useCustomStudio";

type Progress = ReturnType<typeof customerProgress>;
type Snapshot = { docs: CanvasDocument[]; jobs: WorkflowJob[] };
type Row = { progress?: Progress; error?: string };

async function snapshot(project: string): Promise<Snapshot> {
  const [docs, jobs] = await Promise.all([api.listCanvases(project), api.listJobs(project)]);
  return { docs, jobs };
}

function readCustomer(project: string, id: string, { docs, jobs }: Snapshot) {
  const src = docs.find(c => c.id === id);
  if (!src) throw Error("画布缺失");
  const key = draftStorageKey(project, id);
  if (!readStudioJson(key)) throw Error("本机草稿缺失");
  const session = readStudioJson<{ pending?: unknown; suggest?: unknown }>(key + ".session");
  return customerProgress({
    project, src, docs, jobs, draft: restoreDraft(key, src),
    pending: !!(session?.pending || session?.suggest),
    history: readStudioJson<Version[]>(key + ".versions") ?? [],
    check: readStudioJson<ImageCheck>(key + ".check"),
    final: readStudioJson<FinalCut>(key + ".final"),
  });
}

export function CustomerDelivery({ studio, close }: { studio: CustomStudioController; close: () => void }) {
  const { project, customerRows: rows, setCustomerRows, customers, clients, attempt, production } = studio;
  const [states, setStates] = useState<Record<string, Row>>({});
  const [tick, setTick] = useState(0);
  const [operation, setOperation] = useState<{ id: string; title: string }>();
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<Record<string, string>>({});
  const ids = rows.flatMap(row => row.id ? [row.id] : []);
  const selection = JSON.stringify(ids);
  const refresh = () => setTick(v => v + 1);
  useEffect(() => {
    const customers = JSON.parse(selection) as string[];
    if (!customers.length) return;
    let stopped = false;
    let timer: number;
    async function sync() {
      try {
        const data = await snapshot(project);
        const next: Record<string, Row> = {};
        for (const id of customers) {
          try {
            const progress = readCustomer(project, id, data);
            if (progress.output && !await api.assetFileExists(project, progress.output.relativePath)) {
              progress.output = undefined;
              next[id] = { progress, error: "成片文件已移除" };
            } else next[id] = { progress };
          } catch (e) {
            next[id] = { error: e instanceof Error ? e.message : "读取失败" };
          }
        }
        if (stopped) return;
        setStates(next);
        setError("");
        if (Object.values(next).some(r => r.progress?.active)) timer = window.setTimeout(sync, 4000);
      } catch {
        if (!stopped) setError("客户进度读取失败，请刷新后重试");
      }
    }
    function changed(event: StorageEvent) {
      if (event.key?.startsWith("studio.draft." + project + ".")) refresh();
    }
    window.addEventListener("storage", changed);
    void sync();
    return () => { stopped = true; clearTimeout(timer); window.removeEventListener("storage", changed); };
  }, [project, selection, tick]);

  function open(id: string) {
    close();
    void studio.nav(buildWorkspacePath(project, "canvas", id) + "?studio=1");
  }

  function add(raw: string) {
    setCustomerRows(prev => mergeCustomers(prev, raw));
    clients("");
  }

  async function processRows(list: string[], compose: boolean) {
    if (!list.length) return;
    const unchanged = list.filter(id => states[id]?.progress?.approved === 0).length;
    if (compose && !window.confirm("将按镜头顺序合成 " + list.length + " 家客户的 MP4，保留片段原声。仅使用本地素材，不扣积分。" +
      (unchanged ? "\n其中 " + unchanged + " 家全部复用原镜头，未改动视频内容。请确认符合交付要求。" : ""))) return;
    setMessages({});
    let successes = 0;
    try {
      const data = await snapshot(project);
      for (const [index, id] of list.entries()) {
        const key = draftStorageKey(project, id);
        setOperation({ id, title: (compose ? "合成中" : "体检中") + " " + (index + 1) + "/" + list.length });
        try {
          const progress = readCustomer(project, id, data);
          const invalid = await studio.checkFiles(progress.images, id);
          if (!writeStudioJson(key + ".check", { files: progress.files, invalid: invalid.size }))
            throw Error("体检记录未保存，本机空间不足");
          if (compose) {
            const current = readCustomer(project, id, data);
            if (!current.ready || current.inputs !== states[id]?.progress?.inputs) throw Error("草稿或体检状态有变，请核对");
            if (current.output && await api.assetFileExists(project, current.output.relativePath)) continue;
            const name = current.company.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 48) || "客户";
            const { asset } = await api.stitchCanvas(project, id, {
              clipPaths: current.clips.map(a => a.relativePath), audioPaths: [],
              aspectRatio: current.ratio, resolution: "1080p", fps: 25, keepClipAudio: true,
              outputName: name + "-" + crypto.randomUUID().slice(0, 8) + ".mp4",
              burnSubtitles: false, generateSrt: false,
            });
            if (asset?.kind !== "video" || !asset.relativePath || !await api.assetFileExists(project, asset.relativePath))
              throw Error("未取回可用成片");
            if (!writeStudioJson(key + ".final", { inputs: current.inputs, asset }))
              throw Error("成片已存项目素材库，清单记录写入失败");
          }
          successes++;
        } catch (e) {
          setMessages(old => ({ ...old, [id]: e instanceof Error ? e.message : "操作失败" }));
        }
      }
      studio.say((compose ? "已合成 " : "已体检 ") + successes + " / " + list.length + " 家，请逐项核对");
    } finally {
      setOperation(undefined);
      refresh();
    }
  }

  const todo = rows.filter(c => !c.id);
  const ready = ids.filter(id => {
    const p = states[id]?.progress;
    return p?.ready && !p.output;
  });
  const count = ids.filter(id => states[id]?.progress?.output).length;
  return (
    <section className="mc-customers" aria-label="批量客户交付">
      <h3>批量客户交付 · {rows.length} 家</h3>
      <div className="mc-line">
        <StudioButton onClick={() => setCustomerRows(prev => [...prev, { name: "", intro: "" }])}>＋ 新增客户</StudioButton>
        <FileUploadControl label="导入 TXT / TSV" accept=".txt,.tsv"
          onFile={f => void attempt(async () => add(await f.text()))} />
        {!!ids.length && <StudioButton onClick={refresh}>刷新进度</StudioButton>}
        {studio.parent && <StudioButton onClick={() => open(studio.parent!)}>返回客户清单</StudioButton>}
      </div>
      <details>
        <summary>按行粘贴 · 公司名称｜定制需求</summary>
        <textarea rows={3} value={customers} aria-label="粘贴客户名单" placeholder="公司名称｜定制需求"
          onChange={e => clients(e.target.value)} />
        <StudioButton disabled={!customers.trim()} onClick={() => add(customers)}>加入清单</StudioButton>
        <small>　支持制表符。同名客户取最后一行，已创建的草稿不覆盖。</small>
      </details>
      {error && <p role="alert">{error}</p>}
      {rows.map((row, j) => {
        const id = row.id;
        if (!id) return (
          <div className="mc-customer-new" key={j}>
            {(["name", "intro"] as const).map(field => {
              const label = field === "name" ? "公司名称" : "定制需求";
              return <input key={field} aria-label={label + (j + 1)} placeholder={label} value={row[field]}
                onChange={e => setCustomerRows(rows.map(c => c === row ? { ...c, [field]: e.target.value } : c))} />;
            })}
            <StudioButton onClick={() => setCustomerRows(rows.filter(c => c !== row))}>移除</StudioButton>
          </div>
        );
        const p = states[id]?.progress;
        const issue = messages[id] || states[id]?.error || p?.errors[0];
        return (
          <article key={id}>
            <h4>{p?.company || row.name}
              <StudioButton onClick={() => open(id)}>打开草稿 ↗</StudioButton>
            </h4>
            {(p?.intro || row.intro) && <p>{p?.intro || row.intro}</p>}
            {p ? <div className="mc-metrics">
              <div><small>补图完整度</small><strong>{p.imageCount ? p.complete + " / " + p.imageCount : "无素材槽"}</strong></div>
              <div><small>体检状态</small><strong>{p.errors.length ? p.errors.length + " 项需修复" : !p.checked ? "待体检" :
                p.warnings.length ? p.warnings.length + " 项需复核" : "已通过"}</strong></div>
              <div><small>LibTV 生成</small><strong>{p.generated} / {p.submitted} 项</strong><small>{p.status}</small></div>
              <div><small>成片进度</small><strong>{p.clips.length} / {p.total} 镜</strong>
                <small>{operation?.id === id ? operation.title : p.output ? "已合成" : p.ready ? "可合成" : "未就绪"}</small>
                <small>已验收 {p.approved} · 复用 {p.reused}</small></div>
            </div> : !issue && <small>正在读取…</small>}
            {issue && <p role="alert">{issue}</p>}
            {p?.output && <a href={studio.img(p.output)} download={p.output.name}>下载成片 · {p.output.name}</a>}
          </article>
        );
      })}
      <div className="mc-line">
        {!!todo.length && <StudioButton primary disabled={studio.running || studio.unsaved || production.testMode}
          onClick={() => void attempt(studio.createCopies)}>创建 {todo.length} 份草稿 · 不生成</StudioButton>}
        {!!ids.length && <>
          <StudioButton onClick={() => void attempt(() => processRows(ids, false))}>批量体检 · {ids.length}</StudioButton>
          <StudioButton primary disabled={!!error || !ready.length || production.testMode}
            onClick={() => void attempt(() => processRows(ready, true))}>本地合成 · {ready.length}</StudioButton>
          <small>已合成 {count} / {ids.length} 家</small>
        </>}
      </div>
      <small>客户草稿沿用当前素材与剧本，独立保存于本机。进入各草稿确认生成费用并验收，清单只合成已验收和可复用的镜头。</small>
    </section>
  );
}
