import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { Button } from "open-design-ui/button";
import {
  compileMaster,
  editBlock,
  type Mode,
  type Rule,
} from "@shared/master-studio";
import type { AssetRef, CanvasDocument } from "@shared/types";
import { api } from "../../api/client";
import { buildWorkspacePath } from "../../router/paths";
import { canvasKey, useAppStore } from "../../store/useAppStore";
import { CustomStudio } from "./CustomStudio";
import { ChangeDetail } from "./custom-studio/ReplacementChanges";
import { StudioButton } from "./custom-studio/StudioControls";
import {
  readStudioJsonOr,
  writeStudioJson,
} from "./custom-studio/studioStorage";
import "./master-studio.css";

const modes = {
  严格: "仅替换提示词、对白文本和指定素材",
  智能: "同步角色名、场景、分镜和逐句台词，保留独立运镜与灯光字段",
  自由: "同时允许修改运镜、灯光、动作和音效描述",
};
const blank = () => ({ from: "", to: "" });
type Snapshot = { canvas: CanvasDocument; rules: Rule[]; mode: Mode };

export function MasterStudio() {
  const [visible, setVisible] = useState(false);
  const [advanced, advancedMode] = useState(false);
  const source = useAppStore((s) => s.getActiveCanvas());
  const sourceId = source?.id;
  const project = useAppStore((s) => s.activeProjectId);
  const location = useLocation();
  const navigate = useNavigate();

  // Remember an open workshop only across a reload of this tab. An explicit
  // close or navigating to a different canvas must not open it unexpectedly.
  useEffect(() => {
    if (!project || !sourceId || location.pathname !== buildWorkspacePath(project, "canvas", sourceId)) return;
    const key = "studio.reload";
    const value = canvasKey(project, sourceId);
    try {
      if (sessionStorage.getItem(key) === value) {
        sessionStorage.removeItem(key);
        setVisible(true);
      }
    } catch {
      // fail-open: the workshop can still be opened manually.
    }
    if (!visible || advanced) return;
    function remember() {
      try {
        sessionStorage.setItem(key, value);
      } catch {
        // fail-open: session storage is optional.
      }
    }
    window.addEventListener("pagehide", remember);
    return () => window.removeEventListener("pagehide", remember);
  }, [visible, advanced, location.pathname, project, sourceId]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (
      !project ||
      !sourceId ||
      !q.has("studio") ||
      location.pathname !== buildWorkspacePath(project, "canvas", sourceId)
    ) {
      return;
    }
    setVisible(true);
    advancedMode(false);
    q.delete("studio");
    void navigate(
      { pathname: location.pathname, search: q.toString() },
      { replace: true },
    );
  }, [location.search, location.pathname, project, sourceId, navigate]);

  return (
    <>
      <Button
        size="xs"
        className="master-launch"
        variant="plain"
        onClick={() => {
          advancedMode(false);
          setVisible(true);
        }}
      >
        母版工坊
      </Button>
      {visible &&
        project &&
        source &&
        createPortal(
          advanced ? (
            <Workshop
              key={project}
              project={project}
              close={() => setVisible(false)}
            />
          ) : (
            <CustomStudio
              key={canvasKey(project, source.id)}
              project={project}
              current={source}
              close={() => setVisible(false)}
              advanced={() => advancedMode(true)}
            />
          ),
          document.body,
        )}
    </>
  );
}

function Workshop({ project, close }: { project: string; close: () => void }) {
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const library = useAppStore((s) => s.projectAssets[project]);
  const nav = useNavigate();
  const key = "sig.master.v1." + project;
  const [saved, setSaved] = useState<Snapshot[]>(() =>
    readStudioJsonOr<Snapshot[]>(key, []),
  );
  const [index, select] = useState(-1);
  const [rules, setRules] = useState<Rule[]>([blank()]);
  const [mode, setMode] = useState<Mode>("智能");
  const [assets, bind] = useState<Record<string, AssetRef>>({});
  const [focus, focusAsset] = useState("");
  const [shots, toggle] = useState(false);
  const [busy, lock] = useState(false);
  const [message, report] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [history, record] = useState<CanvasDocument[]>([]);
  const [picked, pick] = useState<string[]>([]);
  const [title, rename] = useState("");
  const src = history.at(-1) ?? saved[index]?.canvas ?? canvas;
  if (!src) return null;
  const running = src.nodes.some((n) =>
    ["waiting", "running", "queued"].includes(n.data.status),
  );
  const result = running ? null : compileMaster(src, rules, mode, assets);
  const refs = src.nodes.flatMap((n) =>
    [
      ...(n.data.inputAssets ?? []),
      ...(n.type === "image" ? (n.data.outputAssets ?? []) : []),
    ].map((a) => ({ node: n, a })),
  );
  const inputs = [...new Map(refs.map(({ a }) => [a.id, a])).values()];
  const selected = inputs.find((a) => a.id === focus);
  const videos = src.nodes.filter((n) => n.type === "video");
  const preview = (a: AssetRef) =>
    api.getAssetFileUrl(a.sourceProjectId ?? project, a.relativePath);
  const caption = (a: AssetRef) =>
    refs.find((r) => r.a.id === a.id)?.node.data.label ?? a.name;

  function choose(i: number) {
    record([]);
    pick([]);
    select(i);
    setRules(saved[i]?.rules ?? [blank()]);
    setMode(saved[i]?.mode ?? "智能");
    bind({});
    report("");
  }

  async function create() {
    if (!result || busy) return;
    lock(true);
    try {
      const store = useAppStore.getState();
      const created = await store.createCanvas(
        project,
        result.draft.name + " · 同款",
      );
      if (!created) return;
      const id = canvasKey(project, created.id);
      const { nodes, edges, viewport, consistencyLock } = result.draft;
      useAppStore.setState((s) => ({
        canvases: {
          ...s.canvases,
          [id]: { ...created, nodes, edges, viewport, consistencyLock },
        },
      }));
      await store.saveCanvas(project, created.id, true);
      if (useAppStore.getState().getActiveCanvas()?.id === created.id) {
        void nav(
          buildWorkspacePath(project, shots ? "storyboard" : "canvas", created.id),
        );
      }
      close();
    } catch (e) {
      report(String(e));
    } finally {
      lock(false);
    }
  }

  return (
    <dialog
      className="master-studio"
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) {
          el.showModal();
          void useAppStore.getState().refreshProjectAssets(project);
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <fieldset disabled={busy}>
        <header>
          <strong>母版工坊</strong>
          <small>
            {inputs.length} 份参考素材　/　{videos.length} 个视频镜头
          </small>
          <StudioButton onClick={close}>关闭</StudioButton>
        </header>
        <div>
          <select
            aria-label="母版库"
            value={index}
            onChange={(e) => choose(+e.target.value)}
          >
            <option value={-1}>当前画布</option>
            {saved.map((s, i) => (
              <option key={i} value={i}>
                {s.canvas.name} · V{i + 1}
              </option>
            ))}
          </select>
          <StudioButton
            disabled={!result || !src.nodes.length}
            onClick={() => {
              const next = [...saved, { canvas: src, rules, mode }];
              if (writeStudioJson(key, next)) {
                setSaved(next);
                select(next.length - 1);
                report("已保存母版及文字规则。素材沿用项目文件。");
              } else {
                report("本地空间不足，未保存");
              }
            }}
          >
            保存为本机母版
          </StudioButton>
        </div>
        <p>
          {src.name} · {src.nodes.length} 个节点 · {src.edges.length} 条连线
        </p>
        {inputs.length > 0 && (
          <details open className="master-assets">
            <summary>参考素材 · 点击缩略图替换</summary>
            <section className="master-grid">
              {inputs.map((a) => (
                <StudioButton
                  key={a.id}
                  title={caption(a)}
                  aria-pressed={a.id === focus}
                  onClick={() => focusAsset(a.id === focus ? "" : a.id)}
                >
                  {a.kind === "image" && (
                    <img alt="" src={preview(assets[a.id] ?? a)} />
                  )}
                  <span>
                    {assets[a.id] ? "已替换 · " : ""}
                    {caption(a)}
                  </span>
                </StudioButton>
              ))}
            </section>
          </details>
        )}
        {selected && <p>已选 {caption(selected)} · 在下方选取或上传新素材</p>}
        {inputs
          .filter((a) => a.id === focus)
          .map((a) => (
            <div key={a.id}>
              <span>{a.name}</span>
              <select
                aria-label={a.name}
                value={assets[a.id]?.id ?? ""}
                onChange={(e) => {
                  const b = library?.find((x) => x.id === e.target.value);
                  const next = { ...assets };
                  if (b) next[a.id] = b;
                  else delete next[a.id];
                  bind(next);
                }}
              >
                <option value="">保留参考素材</option>
                {library
                  ?.filter((b) => b.kind === a.kind && b.id !== a.id)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
              <input
                aria-label="上传替换素材"
                type="file"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  lock(true);
                  try {
                    const s = useAppStore.getState();
                    const b = await s.uploadAsset(project, file);
                    await s.refreshProjectAssets(project);
                    if (b.kind !== a.kind) {
                      report("已上传，但素材类型不一致，未绑定");
                    } else {
                      bind({ ...assets, [a.id]: b });
                    }
                  } catch (err) {
                    report(String(err));
                  } finally {
                    lock(false);
                  }
                }}
              />
            </div>
          ))}
        <details className="master-block">
          <summary>剧情段落 · 复制、增减人物戏份或部门</summary>
          <p>
            勾选一整段的图片、视频、配音节点。共享参考图留在上游。复制后可用下方规则单独替换新人物。
          </p>
          <section>
            {src.nodes.map((n) => (
              <label key={n.id}>
                <input
                  type="checkbox"
                  disabled={!!n.data.scriptShots?.length || n.type === "editor"}
                  checked={picked.includes(n.id)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...picked, n.id]
                        : picked.filter((id) => id !== n.id),
                    )
                  }
                />
                {n.data.label} · {n.type} · {n.id}
              </label>
            ))}
          </section>
          <input
            placeholder="新段落名称，如市场部"
            value={title}
            onChange={(e) => rename(e.target.value)}
          />
          {[false, true].map((removeFlag) => (
            <StudioButton
              key={String(removeFlag)}
              disabled={!picked.length || running || (!removeFlag && !title.trim())}
              onClick={() => {
                try {
                  const next = editBlock(
                    src,
                    picked,
                    title.trim(),
                    crypto.randomUUID(),
                    removeFlag,
                  );
                  record([...history, next.canvas]);
                  pick([]);
                  rename("");
                  report(
                    [
                      removeFlag ? "已从草稿移除" : "已在画布下方创建副本",
                      ...next.notes,
                    ].join(" · "),
                  );
                } catch (err) {
                  report(String(err));
                }
              }}
            >
              {removeFlag ? "从草稿移除" : "复制为新段落"}
            </StudioButton>
          ))}
          <StudioButton
            disabled={!history.length}
            onClick={() => {
              record(history.slice(0, -1));
              pick([]);
              report("已撤销段落编辑");
            }}
          >
            撤销段落编辑
          </StudioButton>
        </details>
        <div>
          {(Object.keys(modes) as Mode[]).map((m) => (
            <StudioButton
              key={m}
              aria-pressed={m === mode}
              onClick={() => setMode(m)}
            >
              {m}
            </StudioButton>
          ))}
        </div>
        <p>{modes[mode]}。长词优先，短词检查上下文。请核对下方替换明细。</p>
        {rules.map((r, i) => (
          <div key={i}>
            <select
              aria-label="替换范围"
              value={r.node ?? ""}
              onChange={(e) =>
                setRules(
                  rules.map((x, j) => (j === i ? { ...x, node: e.target.value } : x)),
                )
              }
            >
              <option value="">全画布</option>
              {src.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.data.label}
                </option>
              ))}
            </select>
            {(["from", "to"] as const).map((k) => (
              <input
                key={k}
                placeholder={k === "from" ? "原角色、场景或对白" : "替换为"}
                value={r[k]}
                onChange={(e) =>
                  setRules(
                    rules.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)),
                  )
                }
              />
            ))}
            <StudioButton
              onClick={() => setRules(rules.filter((_, j) => j !== i))}
            >
              移除
            </StudioButton>
          </div>
        ))}
        <StudioButton onClick={() => setRules([...rules, blank()])}>
          ＋ 添加替换
        </StudioButton>
        <hr />
        <div>
          <StudioButton aria-pressed={!shots} onClick={() => toggle(false)}>
            画布节点
          </StudioButton>
          <StudioButton aria-pressed={shots} onClick={() => toggle(true)}>
            分镜
          </StudioButton>
          <span>
            需复核 {result?.draft.nodes.filter((n) => n.data.stale).length ?? 0}{" "}
            个节点
          </span>
        </div>
        <section className="master-review">
          {result?.draft.nodes.map((n) =>
            shots && n.data.scriptShots?.length ? (
              n.data.scriptShots.map((s) => (
                <p key={n.id + s.id}>
                  {s.index} · {s.durationSec}s　{s.scene}　{s.camera}　
                  {s.dialogue}
                </p>
              ))
            ) : shots && n.type !== "video" ? null : (
              <details key={n.id} open={result.affected.has(n.id)}>
                <summary>
                  {n.data.stale ? "● 待复核" : "○ 保留"}　{n.data.label} ·{" "}
                  {n.type}
                </summary>
                {result.changes
                  .filter((c) => c.id === n.id)
                  .map(c => <ChangeDetail key={c.field} change={c} />)}
                {n.data.prompt}
              </details>
            ),
          )}
        </section>
        <footer>
          <p role="status">
            {running
              ? "请等待画布任务结束"
              : message || "新画布保留时间轴，请核对旧剪辑引用。不会自动生成视频。"}
          </p>
          <StudioButton
            className="master-create"
            disabled={!result || !src.nodes.length}
            onClick={() => void create()}
          >
            {busy ? "处理中…" : "创建同款画布"}
          </StudioButton>
        </footer>
      </fieldset>
    </dialog>
  );
}
