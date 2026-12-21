import { useCallback, useEffect, useRef, useState } from "react";
import { recoverStyleVersions, type Version } from "@shared/studio-production";
import { activeVersion, reconcileVersion } from "@shared/studio-queue";
import { api } from "../../../api/client";
import { readStudioJsonOr, writeStudioJson } from "./studioStorage";

export function useStudioQueue(project: string, key: string, source: string, notify: (m: string) => void) {
  const historyKey = key + ".versions";
  const [history, setHistory] = useState<Version[]>(() => {
    const rows = readStudioJsonOr<Version[]>(historyKey, []);
    return Array.isArray(rows) ? rows.filter(v => v?.node && Array.isArray(v.ids)) : [];
  });
  const latest = useRef(history);
  const [pollError, report] = useState("");
  const [storageError, warn] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [tick, refresh] = useState(0);
  const save = useCallback((update: (previous: Version[]) => Version[]) => {
    const next = update(latest.current);
    if (next === latest.current) return true;
    latest.current = next;
    const ok = writeStudioJson(historyKey, next);
    warn(!ok);
    setHistory(next);
    return ok;
  }, [historyKey]);

  // Merge against the latest decisions, including clicks made while a read was
  // in flight. Never replace decisions with the snapshot that started a poll.
  useEffect(() => {
    let stopped = false;
    void api.listCanvases(project).then(docs => {
      if (stopped) return;
      save(previous => {
        const recovered = recoverStyleVersions(source, docs, previous);
        const restored = recovered.map(v => {
          if (!["待核对", "已暂停", "失败"].includes(v.state)) return v;
          const doc = docs.find(c => c.id === v.canvas);
          return doc ? reconcileVersion(v, doc, []) : v;
        });
        return restored.some((v, j) => v !== recovered[j]) ? restored : recovered;
      });
    }).catch(() => {
      // fail-open: retain the local history if canvas discovery is offline.
    });
    return () => { stopped = true; };
  }, [project, source, save, tick]);

  const pending = [...new Set(history.filter(activeVersion).map(v => v.canvas))];
  const batches = JSON.stringify(pending);
  useEffect(() => {
    const ids = JSON.parse(batches) as string[];
    if (!ids.length) return;
    let stopped = false;
    let timer: number;
    async function sync() {
      try {
        const jobs = await api.listJobs(project);
        const docs = await Promise.allSettled(ids.map(id => api.getCanvas(project, id)));
        if (stopped) return;
        save(current => current.map(v => {
          const result = docs[ids.indexOf(v.canvas)];
          if (!activeVersion(v) || result?.status !== "fulfilled") return v;
          return reconcileVersion(v, result.value, jobs);
        }));
        report(docs.some(r => r.status === "rejected") ? "部分任务画布暂时无法读取，正在重试" : "");
      } catch {
        if (!stopped) report("正在重新连接任务队列，请勿重复提交");
      }
      if (!stopped) timer = window.setTimeout(sync, 2500);
    }
    void sync();
    return () => { stopped = true; clearTimeout(timer); };
  }, [batches, project, save, tick]);

  async function pause(canvas: string) {
    if (stopping) return;
    setStopping(true);
    try {
      const current = latest.current.find(v => v.canvas === canvas && activeVersion(v));
      if (!current) return;
      const jobId = current.jobId ?? (await api.listJobs(project)).find(j =>
        j.kind === "workflow" && j.canvasId === canvas && ["queued", "running"].includes(j.status),
      )?.id;
      if (!jobId) throw Error("尚未取得任务编号，请稍后重试");
      const result = await api.cancelJob(jobId, project);
      if (!result.ok) throw Error("任务已经结束或无法暂停，正在核对");
      notify("已停止后续派发。已提交的任务可能仍计费，请等待结果回读。");
    } catch (e) {
      notify(String(e));
    } finally {
      refresh(v => v + 1);
      setStopping(false);
    }
  }

  async function recheck(v: Version) {
    try {
      let doc = await api.getCanvas(project, v.canvas);
      const node = doc.nodes.find(n => n.id === v.node)?.data;
      if (node?.providerId === "libtv" && node.studioSubmitted && node.status !== "completed" &&
          (node.status !== "error" || node.studioUncertain)) {
        await api.recheckStudioLibTV(project, v.canvas, v.node);
        doc = await api.getCanvas(project, v.canvas);
      }
      const jobs = await api.listJobs(project);
      save(prev => prev.map(x => x.node === v.node ? reconcileVersion(x, doc, jobs) : x));
      notify("已重新核对任务与输出，未重复提交");
    } catch (e) {
      notify(String(e));
    }
  }

  return { save, latest, history, pending, pollError, storageError, stopping, pause, recheck };
}
