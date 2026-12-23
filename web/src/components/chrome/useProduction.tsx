import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../api/client";
import { useAppStore } from "../../store/useAppStore";
import { productionScope } from "../remake/production-scope";
import { estimateModelGenerationCostUsd } from "@shared/model-presets";
import { validateCanvasNodeInputs } from "@shared/node-validation";
import { libModels, studioChoices, type StudioChannel } from "@shared/studio-channel";
import {
  modelId,
  productionNode,
  signature,
  slot,
  modality,
  type Version,
  type RequestSpec,
} from "@shared/studio-production";
import type { AssetRef, ModelDescriptor, CanvasDocument } from "@shared/types";
import { activeVersion as active, checkpoints, lockedVersion, reviewVersion } from "@shared/studio-queue";
import type { ShotReport } from "@shared/studio-preflight";
import { ShotCheck, ShotDiff } from "./custom-studio/ShotCheck";
import { useStudioQueue } from "./custom-studio/useStudioQueue";
import { StudioButton } from "./custom-studio/StudioControls";
import {
  readStudioJsonOr,
  STUDIO_DEFAULTS_KEY,
  STUDIO_LIBTV_RATES_KEY,
  writeStudioJson,
} from "./custom-studio/studioStorage";

type Media = "image" | "video" | "text";
const labels = { image: "图片", video: "视频", text: "文本" };
const fmt = (n: number) => (n > 0 ? "$" + Number(n.toFixed(5)) : "待计价");
export function useProduction(
  project: string,
  key: string,
  src: CanvasDocument,
  url: (a: AssetRef) => string,
  apply: (v: Version) => void,
  notify: (m: string) => void,
  top: () => void,
  actions: {
    reject: (v: Version) => void;
    edit: (id: string) => void;
    resume: (list: Version[]) => void;
    inspect: (id: string, model?: ModelDescriptor) => ShotReport | undefined;
    verifyInputs: (list: RequestSpec[]) => Promise<void>;
  },
) {
  const models = useAppStore((s) => s.models);
  const [channel, setChannel] = useState<StudioChannel>("libtv");
  const testMode = channel === "test";
  const channelLabel = testMode ? "sig-dream · 测试模式" : "LibTV · 消耗积分";
  const [identity, verify] = useState<{ token: string; account: string; team?: number }>();
  const [rates, setRates] = useState<Record<string, string>>(() =>
    readStudioJsonOr(STUDIO_LIBTV_RATES_KEY, {}),
  );
  const settings = useAppStore((s) => s.userSettings.defaultModels);
  const account = useAppStore((s) => s.accountStatus);
  const [prefs, setPrefs] = useState<Record<string, string>>(() =>
    readStudioJsonOr(STUDIO_DEFAULTS_KEY, {}),
  );
  const [over, setOver] = useState<Record<string, string>>(() =>
    readStudioJsonOr(key + ".models", {}),
  );
  const { history: allHistory, latest, save, pending, pollError, storageError, stopping, pause, recheck } =
    useStudioQueue(project, key, src.id, notify);
  const history = allHistory.filter(v => modality(v.action) === "text" || v.channel === channel ||
    (!v.channel && !testMode && lockedVersion(v)));
  const remaining = checkpoints(history.filter(v => v.channel === channel));
  const [cart, setCart] = useState<RequestSpec[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [authorizingLibtv, setAuthorizingLibtv] = useState(false);
  const guard = useRef(false);
  const [compare, setCompare] = useState<string[]>([]);

  function choices(t: Media) {
    return studioChoices(models, t, channel);
  }
  function base(t: Media) {
    const all = choices(t);
    return (
      all.find((m) => modelId(m) === prefs[t]) ??
      all.find((m) => m.providerId === "libtv") ??
      all.find((m) => m.id === settings?.[t]) ??
      all.find((m) => m.isDefault) ??
      all[0]
    );
  }
  function model(s: Pick<RequestSpec, "action" | "ids">) {
    const t = modality(s.action);
    return choices(t).find((m) => modelId(m) === over[slot(s)]) ?? base(t);
  }
  function select(t: Media, id?: string) {
    const b = base(t);
    if (!testMode && t !== "text") return <strong className="mc-model">LibTV · {b?.displayName}</strong>;
    return (
      <select
        aria-label={labels[t] + "模型"}
        disabled={sending}
        value={id ? (choices(t).some(m => modelId(m) === over[id]) ? over[id] : "") : b ? modelId(b) : ""}
        onChange={(e) => {
          const obj = { ...(id ? over : prefs), [id ?? t]: e.target.value };
          writeStudioJson(id ? key + ".models" : STUDIO_DEFAULTS_KEY, obj);
          if (id) setOver(obj);
          else setPrefs(obj);
        }}
      >
        {id && (
          <option value="">
            跟随默认 · {b?.displayName || b?.name || "无可用模型"}
          </option>
        )}
        {!b && !id && <option value="">请先配置可用模型</option>}
        {choices(t).map((m) => (
          <option key={modelId(m)} value={modelId(m)}>
            {m.displayName || m.name || m.id} · {m.providerId}
          </option>
        ))}
      </select>
    );
  }
  function quote(s: RequestSpec, m?: ModelDescriptor) {
    if (m?.providerId === "libtv") return 0;
    return m
      ? estimateModelGenerationCostUsd(m, {
          durationSec: s.duration,
          resolution: s.resolution,
          totalTokens: Math.ceil(s.prompt.length * 1.5) + 1500,
        })
      : 0;
  }
  function open(list: RequestSpec[]) {
    if (guard.current) return;
    if (!list.length) throw Error("暂无符合条件的任务");
    setError("");
    verify(undefined);
    setCart(list);
    top();
  }
  const rows = cart.map((s) => {
    const m = model(s);
    const report = s.action === "video" ? actions.inspect(s.ids[0], m) : undefined;
    return { s, m, cost: quote(s, m), report };
  });
  const total = rows.reduce((a, b) => a + b.cost, 0);
  const unknown = rows.filter((r) => !r.cost).length;
  const lib = rows.filter((r) => r.m?.providerId === "libtv");
  const priced = lib.every(r => Number(rates[r.m!.id]) > 0);
  const credits = lib.reduce(
    (a, r) => a + Number(rates[r.m!.id] || 0) * (r.s.duration ?? 1),
    0,
  );
  const allLib = lib.length > 0 && lib.length === rows.length;
  const mixed = lib.length > 0 && !allLib;
  useEffect(() => {
    if (!allLib) return;
    let cancelled = false;
    verify(undefined);
    api
      .checkStudioLibTV(project)
      .then((r) => {
        if (!cancelled) verify(r);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [allLib, project, cart]);

  async function submit() {
    if (guard.current || !rows.length) return;
    guard.current = true;
    setSending(true);
    setError("");
    let posted = false;
    let submittedId = "";
    try {
      const nodes = rows.map(({ s, m, report }, j) => {
        if (report?.errors.length) throw Error(s.label + " · " + report.errors[0]);
        if (!m) {
          throw Error("请先配置可用的" + labels[modality(s.action)] + "模型");
        }
        if (
          latest.current.some(
            (v) => slot(v) === slot(s) && (!v.channel || v.channel === channel) && lockedVersion(v),
          )
        ) {
          throw Error(s.label + " 已在队列中");
        }
        if (modality(s.action) !== "text" && (m.providerId === "libtv") !== !testMode) {
          throw Error("生成通道发生变化，请重新核对");
        }
        const node = productionNode(s, m, crypto.randomUUID(), j);
        if (s.action === "style") {
          node.data.studioSource = src.id;
          node.data.studioStyleTarget = s.ids[0];
        } else if (s.action === "video") {
          node.data.studioSource = src.id;
          node.data.studioVideoTarget = s.ids[0];
          node.data.studioSignature = signature(s);
        }
        return node;
      });
      const doc = { ...src, nodes, edges: [], consistencyLock: undefined };
      for (const n of nodes) {
        if (n.data.providerId === "libtv") continue;
        const issue = validateCanvasNodeInputs(doc, n, {
          models,
          locale: "zh-CN",
        });
        if (issue) throw Error(n.data.label + " · " + issue.message);
      }
      if (mixed || (allLib && !identity)) {
        throw Error("请核对 LibTV 账号，分平台提交");
      }
      await actions.verifyInputs(cart);
      const scope = allLib
        ? ""
        : await productionScope(
            account,
            () => useAppStore.getState().accountStatus,
            () =>
              useAppStore
                .getState()
                .refreshAccount(false, { skipModels: true }),
          );
      const saved = await api.createProductionCanvas(
        project,
        "工坊任务 · " + (allLib ? "LibTV · " : nodes[0].type === "text" ? "" : "测试模式 · ") + rows[0].s.label + " · " + new Date().toLocaleString(),
        nodes,
      );
      if (!saved.revision) throw Error("任务保存失败");
      const target = { nodeIds: nodes.map((n) => n.id) };
      const check = allLib
        ? { rows: [] }
        : await api.reviewRun(project, saved.id, target, saved.revision);
      const blocked = check.rows.find((r) => r.state !== "run");
      if (blocked) {
        throw Error(
          blocked.label +
            " 模型或规格不匹配，请重新选择。" +
            blocked.choices
              .map((x) => x.model ?? [x.durationSec, x.resolution].join(" / "))
              .join("、"),
        );
      }
      const versions: Version[] = rows.map(({ s, m, cost }, j) => ({
        action: s.action,
        ids: s.ids,
        label: s.label,
        options: s.options,
        fullCast: s.fullCast,
        canvas: saved.id,
        node: nodes[j].id,
        model: m!.displayName || m!.id,
        time: Date.now(),
        state: "提交中",
        estimate: cost,
        channel: modality(s.action) === "text" ? undefined : channel,
        credits: allLib && Number(rates[m!.id]) > 0 ? Number(rates[m!.id]) * (s.duration ?? 1) : undefined,
        signature: s.action === "video" ? signature(s) : undefined,
      }));
      if (!save(current => [...versions, ...current])) {
        save(current => current.filter(v => v.canvas !== saved.id));
        throw Error("本机空间不足，无法记录断点，未提交任务");
      }
      setCart([]);
      posted = true;
      submittedId = saved.id;
      const specs = Object.fromEntries(
        nodes
          .filter((n) => n.type === "video")
          .map((n) => [
            n.id,
            {
              durationSec: n.data.durationSec!,
              resolution: n.data.resolution!,
            },
          ]),
      );
      const receipt = allLib
        ? await api.runStudioLibTV(
          project,
          saved.id,
          saved.revision,
          identity!.token,
        )
        : await api.submitStudioBatch(
          project,
          saved.id,
          target.nodeIds,
          saved.revision,
          scope,
          specs,
        );
      save(current => current.map(v => v.canvas === saved.id ? { ...v, jobId: receipt.jobId } : v));
      notify("已提交 " + nodes.length + " 项 · 可在生产中心查看");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (
        posted &&
        e instanceof ApiError &&
        [400, 401, 403, 404, 409, 422, 429].includes(e.status)
      ) {
        save(
          current => current.map((v) =>
            v.canvas === submittedId
              ? { ...v, state: "失败", error: message }
              : v,
          ),
        );
        notify(message);
      } else if (posted) {
        notify("正在核对提交状态，请勿重复提交。" + message);
      } else {
        setError(message);
      }
    } finally {
      setSending(false);
      guard.current = false;
    }
  }

  function media(v: Version) {
    return v.asset?.kind === "video" ? (
      <video controls preload="metadata" src={url(v.asset)} />
    ) : v.asset ? (
      <img src={url(v.asset)} alt={v.label} />
    ) : v.text ? (
      <details>
        <summary>查看文本</summary>
        <pre>{v.text}</pre>
      </details>
    ) : null;
  }

  function records(id?: string) {
    const list = history.filter((v) => !id || slot(v) === id);
    if (!list.length) return null;
    const pair = list.filter((v) => compare.includes(v.node));
    return (
      <div className="prod-log">
        <h3>版本记录 · {list.length} 项</h3>
        {pair.length === 2 && (
          <div className="mc-two">
            {pair.map((v) => (
              <div key={v.node}>
                {v.label} · {new Date(v.time).toLocaleString()}
                {media(v)}
              </div>
            ))}
          </div>
        )}
        {list.map((v) => (
          <article key={v.node}>
            <h4>
              {v.label}
              <small>
                {v.state} · {new Date(v.time).toLocaleString()}
              </small>
            </h4>
            <small>
              {v.model} ·{" "}
              {v.channel === "libtv"
                ? v.credits ? "LibTV · 预估 " + v.credits + " 积分" : "LibTV · 积分以实际账单为准"
                : v.channel === "test" ? "测试模式 · " + (v.cost != null ? "$" + v.cost : fmt(v.estimate))
                : v.cost != null
                ? "任务记录 $" + v.cost
                : "预估 " + fmt(v.estimate)}
            </small>
            {active(v) && <progress max={100} value={v.progress} />}
            {v.error && <p>{v.error}</p>}
            {media(v)}
            {(v.asset || v.text) && (
              <div className="mc-line">
                <StudioButton
                  aria-pressed={compare.includes(v.node)}
                  onClick={() =>
                    setCompare(
                      compare.includes(v.node)
                        ? compare.filter((n) => n !== v.node)
                        : [...compare.slice(-1), v.node],
                    )
                  }
                >
                  对比
                </StudioButton>
                {v.channel === "test" ? <small>仅供测试预览，不写入客户草稿</small> :
                <StudioButton
                  primary
                  onClick={() => {
                    try {
                      apply(v);
                      if (v.asset) {
                        save(current => reviewVersion(current, v, true));
                      }
                    } catch (e) {
                      notify(String(e));
                    }
                  }}
                >
                  {v.text
                    ? "审阅候选"
                    : v.action === "video"
                      ? v.state === "已采用" ? "已通过" : "验收通过"
                    : v.state === "历史版"
                      ? "回退到此版"
                      : "确认使用"}
                </StudioButton>}
                {v.action === "style" && v.channel === "libtv" && v.state === "待审核" && (
                  <StudioButton onClick={() =>
                    save(current => current.map(x => x.node === v.node ? { ...x, state: "历史版" } : x))
                  }>保留原图</StudioButton>
                )}
              </div>
            )}
            {v.action === "video" && !lockedVersion(v) && (
              <div className="mc-line">
                {v.channel !== "test" && v.asset && v.state !== "已退回" && (
                  <StudioButton onClick={() => {
                    actions.reject(v);
                    save(current => reviewVersion(current, v, false));
                  }}>退回重做</StudioButton>
                )}
                <StudioButton onClick={() => actions.edit(v.ids[0])}>修改本镜提示词与素材</StudioButton>
                <StudioButton onClick={() => actions.resume([v])}>单镜重跑并核价</StudioButton>
              </div>
            )}
            {v.state === "待核对" && (
              <StudioButton onClick={() => void recheck(v)}>重新核对结果</StudioButton>
            )}
            {v.action !== "video" && v.state === "失败" && (
              <StudioButton
                onClick={() =>
                  void api
                    .getCanvas(project, v.canvas)
                    .then((c) => {
                      const n = c.nodes.find((node) => node.id === v.node)?.data;
                      if (!n) throw Error("任务已移除");
                      open([
                        {
                          ...v,
                          prompt: n.prompt ?? "",
                          inputs: n.inputAssets ?? [],
                          duration: n.durationSec,
                          ratio: n.aspectRatio,
                          resolution: n.resolution,
                        },
                      ]);
                    })
                    .catch((e) => notify(String(e)))
                }
              >
                重试并核价
              </StudioButton>
            )}
          </article>
        ))}
      </div>
    );
  }

  const panel = cart.length ? (
    <article className="prod-cart">
      <h2>确认生成 · {rows.length} 项</h2>
      <p>
        只发送下列任务的提示词和引用素材到所选模型。确认后可能扣费，结果逐项审核。
      </p>
      {allLib && (
        <div className="mc-info">
          LibTV · {identity?.account ?? (error ? "账号未确认" : "正在核对账号…")}
          {identity?.team != null && (identity.team ? " · 团队 " + identity.team : " · 个人空间")}
          {" "}· 消耗 LibTV 积分。确认后将新建一个
          LibTV 项目并上传所列参考图。
          {lib[0].s.action === "video"
            ? "全能参考 · " +
              lib.reduce((a, r) => a + (r.s.duration ?? 0), 0) +
              " 秒"
            : "每项 1 张"}
        </div>
      )}
      {testMode && rows.some(r => modality(r.s.action) !== "text") && (
        <p role="alert">sig-dream 测试模式 · 所选服务商可能收费。结果仅预览，不写入正式客户草稿。</p>
      )}
      {mixed && <p role="alert">请分平台提交，将不同平台的任务移出本批。</p>}
      {rows.map(({ s, cost, m, report }, j) => (
        <div key={slot(s)}>
          <h4>
            {s.label}
            <small>
              {s.inputs.length} 张图{" "}
              {s.duration ? s.duration + " 秒 · " + s.resolution : ""} ·{" "}
              {m?.providerId === "libtv" && Number(rates[m.id]) > 0
                ? Number(rates[m.id]) * (s.duration ?? 1) + " 积分"
                : fmt(cost)}
            </small>
          </h4>
          {select(modality(s.action), slot(s))}
          {report && <>
            <ShotCheck report={report} />
            <details>
              <summary>改动前后对比 · 图序、剧情与台词</summary>
              <ShotDiff report={report} url={url} />
            </details>
          </>}
          <details>
            <summary>查看输入与提示词</summary>
            <div className="mc-line">
              {s.inputs.map((a, i) => (
                <img key={i} height="60" width="66" alt="" src={url(a)} />
              ))}
            </div>
            <pre>{s.prompt}</pre>
          </details>
          {rows.length > 1 && (
            <StudioButton
              disabled={sending}
              onClick={() => setCart(cart.filter((_, i) => i !== j))}
            >
              移除此项
            </StudioButton>
          )}
        </div>
      ))}
      {allLib ? (
        <h3>
          {priced && credits > 0
            ? "按自填单价估算 " + Number(credits.toFixed(2)) + " 积分"
            : "扣除 LibTV 积分 · 以实际账单为准"}
        </h3>
      ) : (
        <>
          <h3>
            预计{" "}
            {unknown === rows.length
              ? "待计价"
              : "$" + Number(total.toFixed(5))}
            {unknown ? " · " + unknown + " 项无报价，实际可能产生费用" : ""}
          </h3>
          <p>美元估算，文本按预估用量计算，以服务商实际账单为准。</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {allLib && !sending && (identity || error) && (
        <div className="mc-line">
          <StudioButton disabled={authorizingLibtv} onClick={() => open([...cart])}>
            重新核对 LibTV 账号
          </StudioButton>
          {!identity && (
            <StudioButton
              disabled={authorizingLibtv}
              onClick={() => {
                setAuthorizingLibtv(true);
                setError("正在拉起浏览器进行 LibTV 授权登录，完成后会自动返回…");
                api
                  .loginStudioLibTV(project)
                  .then((info) => {
                    verify(info);
                    setError("");
                  })
                  .catch((e) => setError(e instanceof ApiError ? e.message : String(e)))
                  .finally(() => setAuthorizingLibtv(false));
              }}
            >
              {authorizingLibtv ? "等待浏览器授权…" : "一键授权登录 LibTV"}
            </StudioButton>
          )}
        </div>
      )}
      <div className="mc-line">
        <StudioButton disabled={sending} onClick={() => setCart([])}>
          取消
        </StudioButton>
        <StudioButton
          primary
          disabled={
            sending || rows.some((r) => !r.m || !!r.report?.errors.length) || mixed || (allLib && !identity)
          }
          onClick={() => void submit()}
        >
          {sending ? "提交中…" : "确认费用并生成 " + rows.length + " 项"}
        </StudioButton>
      </div>
    </article>
  ) : null;

  const defaults = (
    <>
      <div className="mc-line" role="group" aria-label="图片与视频生成通道">
        <StudioButton disabled={!!cart.length || sending} aria-pressed={!testMode} onClick={() => setChannel("libtv")}>LibTV · 正式生成</StudioButton>
        <StudioButton disabled={!!cart.length || sending} aria-pressed={testMode} onClick={() => setChannel("test")}>sig-dream · 测试模式</StudioButton>
      </div>
      <p>{testMode
        ? "仅本次打开期间有效。测试模型可能另行收费，结果仅供预览。"
        : "生图、补图和视频统一使用 LibTV 积分。连接不可用时停止提交。"} 文本分析和改编使用已配置的文本模型。</p>
      <div className="mc-cards">
        {(["image", "text", "video"] as const).map((t) => (
          <label key={t}>
            默认{labels[t]}模型{select(t)}
          </label>
        ))}
      </div>
      {!testMode && <details>
        <summary>LibTV 积分估算 · 自填单价（选填）</summary>
        <div className="mc-two">
          {libModels.map((m) => (
            <label key={m.id}>
              {m.name} · 每{m.modality === "video" ? "秒" : "张"}积分
              <input
                type="number"
                min="0"
                placeholder="未提供报价"
                value={rates[m.id] ?? ""}
                onChange={(e) => {
                  const v = {
                    ...rates,
                    [m.id]: Number(e.target.value) > 0 ? e.target.value : "",
                  };
                  setRates(v);
                  writeStudioJson(STUDIO_LIBTV_RATES_KEY, v);
                }}
              />
            </label>
          ))}
        </div>
      </details>}
    </>
  );

  function mark(node: string) {
    save(current => current.map((v) => (v.node === node ? { ...v, state: "已采用" } : v)));
  }

  return {
    open,
    testMode,
    channelLabel,
    panel,
    defaults,
    records,
    history,
    sending,
    mark,
    model,
    select,
    remaining,
    progress: (
      <>
        {storageError && <p role="alert">版本记录未能保存，请释放本机空间后再继续。</p>}
        {pending.map(canvas => {
          const list = allHistory.filter(v => v.canvas === canvas);
          const running = list.filter(active);
          const first = running.find(v => v.state === "生成中") ?? running[0];
          return (
            <div className="mc-info mc-queue" key={canvas}>
              <strong>{first.channel === "libtv" ? "LibTV · " : first.channel === "test" ? "测试模式 · " : ""}{first.label} · {first.state}</strong>
              <small>{list.filter(v => v.asset || v.text).length} / {list.length} 已完成</small>
              <StudioButton
                disabled={stopping || running.every(v => v.state === "正在收尾")}
                onClick={() => void pause(canvas)}
              >暂停本批队列</StudioButton>
              <small>保留已完成项，已提交服务商的任务仍可能计费。</small>
            </div>
          );
        })}
        {pollError && <p role="alert">{pollError}</p>}
        {!panel && (["video", "style"] as const).map(action => {
          const list = remaining.filter(v => v.action === action);
          return list.length ? (
            <div key={action} className="mc-info mc-queue">
              <strong>{action === "video" ? "视频" : "图片"} · 暂停、失败或退回 {list.length} 项</strong>
              <StudioButton onClick={() => actions.resume(list)}>断点续跑并核价</StudioButton>
              <small>按当前草稿重新核对，仅继续未完成项。</small>
            </div>
          ) : null;
        })}
      </>
    ),
  };
}
