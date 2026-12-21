import { guideSteps } from "@shared/studio-guide";
import { kinds } from "@shared/studio-library";
import type { CanvasDocument } from "@shared/types";
import { AssetLibraryStep } from "./custom-studio/AssetLibraryStep";
import { CastingStep } from "./custom-studio/CastingStep";
import { CompanyInfoStep } from "./custom-studio/CompanyInfoStep";
import { PreviewDeliveryStep } from "./custom-studio/PreviewDeliveryStep";
import { ProductionCenterStep } from "./custom-studio/ProductionCenterStep";
import { ScriptAdaptStep } from "./custom-studio/ScriptAdaptStep";
import {
  LocalClipsBanner,
  StudioStepHeader,
  StudioTicketAndSuggestions,
} from "./custom-studio/StudioBanners";
import { StudioButton } from "./custom-studio/StudioControls";
import { PRO_STEP_ORDER, STUDIO_STEPS } from "./custom-studio/studioHelpers";
import { StudioWorkbench } from "./custom-studio/StudioWorkbench";
import { useCustomStudio } from "./custom-studio/useCustomStudio";
import "./custom-studio.css";

export function CustomStudio({
  project,
  current,
  close,
  advanced,
}: {
  project: string;
  current: CanvasDocument;
  close: () => void;
  advanced: () => void;
}) {
  const studio = useCustomStudio({ project, current, close });
  const {
    nav,
    src,
    step,
    pro,
    stage,
    busy,
    msg,
    reading,
    running,
    pending,
    suggest,
    blocked,
    items,
    dialog,
    body,
    move,
    attempt,
    create,
    switchLayout,
    production,
  } = studio;

  return (
    <dialog
      ref={dialog}
      className={
        "mc" + (pro ? " mh-pro" : "") + (production.panel ? " mh-review" : "")
      }
      aria-label="母版工坊"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy && !production.sending) {
          if (production.panel) return;
          close();
        }
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          e.ctrlKey &&
          e.shiftKey &&
          e.code === "KeyL" &&
          !e.repeat &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault();
          switchLayout(!pro);
        }
      }}
    >
      <fieldset disabled={busy || production.sending}>
        <header>
          <StudioButton
            disabled={!!production.panel}
            onClick={() => {
              close();
              void nav("/remake");
            }}
          >
            我的母版
          </StudioButton>
          <strong aria-live="polite">
            母版工坊 · {pro ? "专业工作台" : "引导模式"}
          </strong>
          <span>{src.name} · {studio.unsaved ? "存储空间不足，草稿未保存" : studio.ready ? "草稿已自动保存" : "正在读取母版"}</span>
          <StudioButton className="mc-channel" aria-label="生成通道设置" disabled={!!production.panel}
            onClick={() => move(10)}>{production.channelLabel}</StudioButton>
          <StudioButton
            disabled={!!production.panel || !studio.plan || !studio.shots.length}
            onClick={() => void attempt(studio.preflight)}
          >
            一键体检与对比{studio.issues.length ? " · " + studio.issues.length : ""}
          </StudioButton>
          <StudioButton
            primary
            disabled={!!production.panel}
            onClick={() => move(10)}
          >
            生产中心 · {production.history.length}
          </StudioButton>
          <StudioButton disabled={!!production.panel} onClick={advanced}>
            高级编辑
          </StudioButton>
          <StudioButton aria-label="关闭" onClick={close}>
            ✕
          </StudioButton>
        </header>
        <nav>
          {!pro
            ? guideSteps.map((g, j) => (
                <StudioButton
                  key={g.page}
                  aria-current={stage === j ? "step" : undefined}
                  disabled={!!production.panel}
                  onClick={() => move(g.page)}
                >
                  <b>{j + 1}</b>
                  {g.title}
                </StudioButton>
              ))
            : PRO_STEP_ORDER.map((i, j) => (
                <StudioButton
                  key={i}
                  aria-current={step === i ? "step" : undefined}
                  disabled={!!production.panel}
                  onClick={() => move(i)}
                >
                  <b>{j + 1}</b>
                  {STUDIO_STEPS[i]}
                  {i >= 3 && i <= 7 && (
                    <small>
                      {items.filter((a) => a.kind === kinds[i - 3]).length}
                    </small>
                  )}
                </StudioButton>
              ))}
        </nav>
        {pro && !production.panel && <StudioWorkbench studio={studio} />}
        <main ref={body}>
          {production.progress}
          <LocalClipsBanner studio={studio} />
          {production.panel}
          <div hidden={!!production.panel}>
            <StudioTicketAndSuggestions studio={studio} />
            <StudioStepHeader studio={studio} />
            {step === 0 && <CompanyInfoStep studio={studio} />}
            {step === 2 && <ScriptAdaptStep studio={studio} />}
            {step >= 3 && step <= 7 && <AssetLibraryStep studio={studio} />}
            {step === 8 && <CastingStep studio={studio} />}
            {step === 10 && (
              <ProductionCenterStep studio={studio} close={close} />
            )}
            {step === 9 && <PreviewDeliveryStep studio={studio} />}
          </div>
        </main>
        <footer>
          <div className="mh-switch" role="group" aria-label="切换工作模式">
            {["引导模式", "专业工作台"].map((label, index) => (
              <StudioButton
                key={label}
                aria-pressed={pro === Boolean(index)}
                title="切换工作模式（Control + Shift + L）"
                onPointerDown={(event) => {
                  if (event.isPrimary && event.button === 0) {
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }
                }}
                onPointerUp={(event) => {
                  if (
                    event.isPrimary &&
                    event.button === 0 &&
                    event.currentTarget.hasPointerCapture(event.pointerId)
                  ) {
                    switchLayout(Boolean(index));
                  }
                }}
                onClick={() => switchLayout(Boolean(index))}
              >
                {label}
              </StudioButton>
            ))}
          </div>
          <small role="status">
            {busy
              ? reading || "处理中…"
              : msg ||
                (running
                  ? "请等待母版任务结束"
                  : pending
                    ? "请先在剧本页确认改编结果"
                    : "确认费用后才会提交生成任务")}
          </small>
          {!pro && !production.panel && stage > 0 && (
            <StudioButton onClick={() => move(guideSteps[stage - 1].page)}>
              上一步
            </StudioButton>
          )}
          {!production.panel && (
            <>
              {(step === 9 || (!pro && step === 10)) && (
                <StudioButton
                  primary={pro || step === 10}
                  disabled={blocked}
                  onClick={() => void attempt(create)}
                >
                  创建同款画布
                </StudioButton>
              )}
              {pro && step !== 9 && (
                <StudioButton primary onClick={() => move(9)}>
                  预览与另存
                </StudioButton>
              )}
              {!pro && stage < 5 && (
                <StudioButton
                  primary
                  disabled={!!pending || !!suggest}
                  onClick={() => move(guideSteps[stage + 1].page)}
                >
                  下一步 · {guideSteps[stage + 1].title} →
                </StudioButton>
              )}
            </>
          )}
        </footer>
      </fieldset>
    </dialog>
  );
}
