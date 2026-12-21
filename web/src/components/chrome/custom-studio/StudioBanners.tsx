import { guideSteps } from "@shared/studio-guide";
import { FileUploadControl, StudioButton } from "./StudioControls";
import {
  readScriptFileText,
  STUDIO_STEP_HINTS,
  STUDIO_STEPS,
} from "./studioHelpers";
import type { CustomStudioController } from "./useCustomStudio";

export function LocalClipsBanner({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const {
    localClips,
    production,
    step,
    todo,
    reading,
    reviewed,
    attempt,
    analyzeClips,
    patch,
    d,
    move,
    say,
  } = studio;

  if (!localClips.length || production.panel || (step !== 0 && step !== 2)) {
    return null;
  }

  return (
    <div className="mc-info">
      <strong>本地分段 · {localClips.length} 镜</strong>
      <p>
        已保留分段画面、原声和关键帧。AI 可进一步拆解动作、运镜和对白，结果保留为候选稿。
      </p>
      <StudioButton
        disabled={!todo.length}
        onClick={() => void attempt(analyzeClips)}
      >
        {reading || "AI 分析剩余 " + todo.length + " 镜"}
      </StudioButton>
      {localClips.some((n) => reviewed[n.id]) && (
        <details>
          <summary>审核并应用分镜提示词</summary>
          {localClips
            .filter((n) => reviewed[n.id])
            .map((n) => (
              <p key={n.id}>
                <b>{n.data.label}</b>　{reviewed[n.id]}
              </p>
            ))}
          <StudioButton
            onClick={() => {
              patch({
                scripts: {
                  ...Object.fromEntries(
                    localClips
                      .filter((n) => reviewed[n.id])
                      .map((n) => [n.id, reviewed[n.id]]),
                  ),
                  ...d.scripts,
                },
              });
              move(2);
              say("已填入未编辑的镜头，原有手改内容保留");
            }}
          >
            填入未编辑镜头
          </StudioButton>
        </details>
      )}
    </div>
  );
}

export function StudioTicketAndSuggestions({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const {
    ticket,
    handled,
    task,
    img,
    ready,
    applyAI,
    suggest,
    get,
    shots,
    name,
    applySuggestion,
    review,
  } = studio;

  return (
    <>
      {ticket && !handled && (ticket.role || ticket.action === "style") && task?.providerId !== "libtv" ? (
        <div className="mc-info">旧版图片任务 · 仅供预览。请在素材库使用 LibTV 重新生成并审核。
          {task?.outputAssets?.[0] && <img className="mc-ticket-preview" alt="旧版预览" src={img(task.outputAssets[0])} />}
        </div>
      ) : ticket && !handled && (
        <div className="mc-info">
          AI 准备画布 ·{" "}
          {task?.status === "completed"
            ? "结果已就绪"
            : "请先关闭工坊，手动运行准备节点。完成后重新打开工坊。"}
          {ticket.action === "style" && task?.outputAssets?.[0] && (
            <img
              className="mc-ticket-preview"
              alt="生成预览"
              src={img(task.outputAssets[0])}
            />
          )}
          <StudioButton
            disabled={!ready || task?.status !== "completed"}
            onClick={applyAI}
          >
            {ticket.action === "style" || ticket.role ? "应用生成图" : "查看候选"}
          </StudioButton>
        </div>
      )}
      {suggest && (
        <article>
          <h4>AI 候选 · 确认后仍可手动修改</h4>
          {suggest.map((r) => (
            <details key={r.id} open>
              <summary>
                {get(r.id)?.name ?? shots.find((n) => n.id === r.id)?.data.label}
              </summary>
              {r.parts
                .map((id) => (get(id) ? name(get(id)!) : "已移除"))
                .join("、") || "无匹配"}
              {r.prompt && <p>{r.prompt}</p>}
            </details>
          ))}
          <div className="mc-line">
            <StudioButton
              primary
              disabled={suggest.some((r) => r.parts.some((id) => !get(id)))}
              onClick={applySuggestion}
            >
              应用到草稿
            </StudioButton>
            <StudioButton onClick={() => review(undefined)}>放弃</StudioButton>
          </div>
        </article>
      )}
    </>
  );
}

export function StudioStepHeader({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const {
    pro,
    step,
    stage,
    attempt,
    patch,
    d,
    photos,
    batch,
    move,
    proposals,
    get,
    name,
  } = studio;

  if (pro) {
    return (
      <>
        <h2>{STUDIO_STEPS[step]}</h2>
        <p>{STUDIO_STEP_HINTS[step]}</p>
      </>
    );
  }

  return (
    <section className="six-guide">
      <small>同款制作向导　{stage + 1} / 6</small>
      <h2>{guideSteps[stage].title}</h2>
      <p>{guideSteps[stage].hint}</p>
      {step === 0 && (
        <FileUploadControl
          label="导入客户资料"
          accept=".txt,.md,.docx"
          onFile={(file) =>
            void attempt(async () => {
              const intro = (await readScriptFileText(file)).trim();
              if (!intro) throw Error("未读到客户资料");
              patch({ intro: [d.intro, intro].filter(Boolean).join("\n") });
            })
          }
        />
      )}
      {step === 3 && photos.length > 0 && (
        <StudioButton onClick={() => batch(photos)}>
          批量定妆 · {photos.length} 位
        </StudioButton>
      )}
      {stage === 3 && (
        <div className="mc-line">
          {[8, 4, 5, 6, 7].map((i) => (
            <StudioButton
              key={i}
              aria-pressed={step === i}
              onClick={() => move(i)}
            >
              {STUDIO_STEPS[i]}
            </StudioButton>
          ))}
        </div>
      )}
      {step === 8 && proposals.length > 0 && (
        <details>
          <summary>按名称补充参考图 · {proposals.length} 镜</summary>
          {proposals.map(({ n, next, existing }) => (
            <p key={n.id}>
              {n.data.label} ·{" "}
              {next
                .slice(existing.length)
                .map((k) => name(get(k)!))
                .join("、")}
            </p>
          ))}
          <StudioButton
            disabled={proposals.some((x) => x.next.length > 10)}
            onClick={() =>
              patch({
                refs: {
                  ...d.refs,
                  ...Object.fromEntries(proposals.map((x) => [x.n.id, x.next])),
                },
              })
            }
          >
            补充到草稿
          </StudioButton>
        </details>
      )}
      {step === 9 && photos.length > 0 && (
        <StudioButton onClick={() => move(3)}>
          返回定妆 · {photos.length} 位尚未采用新图
        </StudioButton>
      )}
    </section>
  );
}
