import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "open-design-ui/button";
import { api } from "../../api/client";
import { apiFetch } from "../../api/transport";
import { buildWorkspacePath } from "../../router/paths";
import { useAppStore } from "../../store/useAppStore";
import { initialCustom } from "@shared/master-custom";
import { fromAnalysis, localMaster, type Part } from "@shared/master-hub";
import type { AdaptAnalysis, AdaptDraft } from "@shared/remake-types";
import type { ProjectMetadata } from "@shared/types";
import {
  draftStorageKey,
  readStudioJson,
  removeStudioKey,
  writeStudioJson,
} from "../chrome/custom-studio/studioStorage";
import "./master-hub.css";

export const studioPath = (p: string, c: string) =>
  buildWorkspacePath(p, "canvas", c) + "?studio=1";

export function Shelf() {
  const nav = useNavigate();
  const [projects, set] = useState<ProjectMetadata[]>([]);
  const [filter, search] = useState("");
  const [open, expand] = useState(false);
  const [error, report] = useState("");

  useEffect(() => {
    void api
      .listProjects()
      .then(set)
      .catch((e) => report(String(e)));
  }, []);

  const list = projects
    .flatMap((p) =>
      p.canvases
        .filter(
          (c) =>
            !c.name.startsWith("工坊任务") &&
            (p.name + c.name)
              .toLowerCase()
              .includes(filter.trim().toLowerCase()),
        )
        .map((c) => ({ p, c })),
    )
    .sort(
      (a, b) =>
        Number(b.p.name.includes("母版")) - Number(a.p.name.includes("母版")) ||
        b.c.updatedAt.localeCompare(a.c.updatedAt),
    );

  return (
    <section className="mh-shelf">
      <div>
        <strong>我的母版</strong>
        <span>从已有画布定制，原工程保留</span>
        <input
          aria-label="搜索母版"
          placeholder="搜索项目或画布"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <section>
        {list.slice(0, open ? list.length : 3).map(({ p, c }) => (
          <Button
            type="button"
            variant="plain"
            key={p.id + c.id}
            onClick={() => nav(studioPath(p.id, c.id))}
          >
            <small>{p.name}</small>
            <b>{c.name}</b>
            <span>{c.nodeCount ?? "—"} 个节点　打开工坊 ↗</span>
          </Button>
        ))}
      </section>
      {list.length > 3 && (
        <Button type="button" variant="plain" onClick={() => expand(!open)}>
          {open ? "收起" : "全部画布 · " + list.length}
        </Button>
      )}
      {!list.length && (
        <p>{filter ? "没有匹配画布" : "可从下方视频或剧本创建母版"}</p>
      )}
    </section>
  );
}

async function launch(p: string, c: string) {
  await useAppStore.getState().refreshProjects();
  return studioPath(p, c);
}

export async function adaptMaster(a: AdaptAnalysis, d?: AdaptDraft | null) {
  const { nodes, items, refs } = fromAnalysis(a, d);
  if (!nodes.length) throw Error("未找到可用分镜");
  const { project, canvas } = await api.createProject({
    name: "母版 · " + (d?.adaptedTitle || a.sourceTitle),
    kind: "video",
    aspectRatio: d?.aspectRatio ?? a.aspectRatio,
  });
  const original = canvas ?? (await api.getCanvas(project.id, project.activeCanvasId));
  const saved = await api.saveCanvas(project.id, { ...original, nodes, edges: [] });
  writeStudioJson(draftStorageKey(project.id, saved.id), {
    ...initialCustom(saved),
    items,
    refs,
    brief: d?.logline ?? a.logline,
  });
  return launch(project.id, saved.id);
}

export async function ingest(file: File, progress: (s: string) => void) {
  if (file.size > 32 * 1024 ** 3) throw Error("本机分段导入支持最大 32 GB");
  const key =
    "studio.local." + JSON.stringify([file.name, file.size, file.lastModified]);
  let entry = readStudioJson<{ id: string; cid: string; token: string }>(key);
  if (!entry) {
    const { project } = await api.createProject({
      name: "母版 · " + file.name,
      kind: "video",
    });
    entry = {
      id: project.id,
      cid: project.activeCanvasId,
      token: crypto.randomUUID(),
    };
    writeStudioJson(key, entry);
  }
  const { id, cid, token } = entry;
  const post = async (op: string, body?: Blob) => {
    const r = await apiFetch("/projects/" + id + "/studio-media/" + token + "/" + op, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/octet-stream" },
    });
    const result = (await r.json()) as {
      error?: string;
      offset: number;
      assets?: Part[];
      progress?: string;
    };
    if (!r.ok) throw Error(result.error || "本地分析服务不可用");
    return result;
  };
  const original = await api.getCanvas(id, cid);
  if (original.nodes.length) {
    removeStudioKey(key);
    throw Error("目标画布已编辑，已保护现有内容。请重新导入到新项目。");
  }
  let state = await post("status");
  while (state.offset < file.size) {
    progress("本地缓存 " + Math.floor((state.offset / file.size) * 100) + "%");
    state = await post(
      "append?offset=" + state.offset,
      file.slice(state.offset, state.offset + 8 * 1024 ** 2),
    );
  }
  if (!state.progress && !state.assets) await post("convert?size=" + file.size);
  while (!state.assets) {
    await new Promise((resolve) => setTimeout(resolve, 950));
    state = await post("status");
    if (state.error) throw Error(state.error);
    if (!state.assets && !state.progress) {
      throw Error("服务已重启，请重新选择原文件续传");
    }
    progress(state.progress || "正在保存母版");
  }
  if (!state.assets.length) throw Error("未识别有效分镜");
  const saved = await api.saveCanvas(id, {
    ...original,
    ...localMaster(state.assets),
  });
  removeStudioKey(key);
  await post("finish").catch(() => {
    // fail-open: temp upload cleanup is best-effort after canvas persistence succeeds
  });
  return launch(id, saved.id);
}
