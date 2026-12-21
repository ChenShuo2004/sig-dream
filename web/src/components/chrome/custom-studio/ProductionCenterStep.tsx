import { kinds } from "@shared/studio-library";
import { CustomerDelivery } from "./CustomerDelivery";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

export function ProductionCenterStep({
  studio,
  close,
}: {
  studio: CustomStudioController;
  close: () => void;
}) {
  const {
    shots,
    affected,
    missing,
    choose,
    move,
    attempt,
    ai,
    changedParts,
    batch,
    reports,
    todoShots,
    queueable,
    videos,
    production,
    items,
  } = studio;

  return (
    <>
      {production.defaults}
      <h3>智能生产计划</h3>
      <div className="mc-info">
        <p>
          {shots.length} 镜 · 复用 {shots.length - affected.length} 镜 · 待生成{" "}
          {todoShots.length} 镜 · 处理或待验收 {affected.length - todoShots.length} 镜 · 缺图 {missing.length} 项
        </p>
        {affected.length > 0 && (
          <div className="mc-line">
            {affected.map((n) => (
              <StudioButton
                key={n.id}
                onClick={() => {
                  choose(shots.indexOf(n));
                  move(8);
                }}
              >
                {n.data.label} ·{" "}
                {reports[n.id]?.errors.length
                  ? "体检需修复"
                  : studio.status(n) ??
                    (n.data.outputAssets?.length ? "引用或剧本已变" : "无成片")}
              </StudioButton>
            ))}
          </div>
        )}
        <div className="mc-line">
          <StudioButton
            disabled={!shots.length}
            onClick={() => void attempt(() => ai("cast"))}
          >
            AI 编排出镜
          </StudioButton>
          <StudioButton
            disabled={!changedParts.length}
            onClick={() => batch(changedParts)}
          >
            重绘关联分镜 · {changedParts.length}
          </StudioButton>
          <StudioButton
            primary
            disabled={
              !todoShots.length || todoShots.some(n => !!reports[n.id]?.errors.length)
            }
            onClick={() => videos(todoShots)}
          >
            核对待生成视频 · {todoShots.length}
          </StudioButton>
        </div>
        <small>先审核图片，再按批次确认视频费用。没有确认的任务不会提交。</small>
      </div>
      <CustomerDelivery studio={studio} close={close} />
      <h3>批量生成</h3>
      <div className="mc-line">
        {kinds.map((k) => {
          const list = items.filter((i) => i.kind === k);
          return (
            <StudioButton
              key={k}
              disabled={!list.length}
              onClick={() => batch(list)}
            >
              {k} · {list.length}
            </StudioButton>
          );
        })}
        <StudioButton
          disabled={!changedParts.length}
          onClick={() => batch(changedParts)}
        >
          受影响分镜 · {changedParts.length}
        </StudioButton>
        <StudioButton disabled={!queueable.length} onClick={() => videos(queueable)}>
          全部未验收视频 · {queueable.length}
        </StudioButton>
        <StudioButton
          disabled={!todoShots.length}
          onClick={() => videos(todoShots)}
        >
          改动视频 · {todoShots.length}
        </StudioButton>
      </div>
      <p>批量跳过处理中、待核对、待验收及已通过的镜头。需要重新生成时，请到「出镜编排」单镜重跑。</p>
      <div className="mc-info">
        待审核 {production.history.filter((v) => v.state === "待审核").length}
        　·　失败 {production.history.filter((v) => v.state === "失败").length}
        {production.testMode ? " · 测试结果仅供预览" : " · LibTV 积分以实际账单为准"}
      </div>
      {production.records()}
    </>
  );
}
