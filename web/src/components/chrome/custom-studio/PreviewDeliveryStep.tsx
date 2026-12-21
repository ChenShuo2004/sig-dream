import { ShotCheck, ShotDiff } from "./ShotCheck";
import { ReplacementChanges } from "./ReplacementChanges";
import { MissingAssets } from "./RecastPanel";
import { ImpactMatrixCard, RevisionSnapshotsCard } from "./CoordinationPanel";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

export function PreviewDeliveryStep({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const {
    shots,
    d,
    approved,
    update,
    name,
    issues,
    broken,
    changedParts,
    items,
    affected,
    production,
    compare,
    show,
    pictures,
    img,
    reports,
    edit,
    todoShots,
  } = studio;

  return (
    <>
      <ImpactMatrixCard studio={studio} />
      <RevisionSnapshotsCard studio={studio} />
      <div className="mc-info">
        <h4>体检报告 · {shots.length} 镜</h4>
        <p>{issues.length} 项需修复 · {Object.values(reports).reduce((sum, r) => sum + r.warnings.length, 0)} 项需复核</p>
        {shots.map(n => {
          const report = reports[n.id];
          if (!report || (!report.errors.length && !report.warnings.length)) return null;
          return (
            <div className="mc-line" key={n.id}>
              <StudioButton onClick={() => edit(n.id)}>{n.data.label} · 去检查</StudioButton>
              <small>{[...report.errors, ...report.warnings].join(" · ")}</small>
            </div>
          );
        })}
        <small>按当前模型和最终图序检查。原品牌、原人名按替换记录检查文字，画面中的标识请人工复核。</small>
      </div>
      {shots
        .filter((n) => d.videos?.[n.id])
        .map((n) => (
          <p key={n.id}>
            {n.data.label} ·{" "}
            {approved(n) ? "已确认新视频" : "输入已变更，旧版本不会写入"}
          </p>
        ))}
      {Object.values(d.items ?? {}).some((i) => i.hidden) && (
        <div className="mc-line">
          {Object.values(d.items ?? {})
            .filter((i) => i.hidden)
            .map((i) => (
              <StudioButton
                key={i.id}
                onClick={() => update(i, { hidden: false })}
              >
                恢复素材 · {i.name}
              </StudioButton>
            ))}
        </div>
      )}
      <MissingAssets studio={studio} />
      {broken.length > 0 && <p>存在无效引用，请在出镜编排中移除。</p>}
      {changedParts.length > 0 && (
        <p>
          已关联的素材发生变化，原分镜图尚未重绘：
          {changedParts.map(name).join("、")}
        </p>
      )}
      {Object.keys(d.refs ?? {}).length > 0 && (
        <p>已手动或智能编排引用，请逐镜核对 @图片 编号、出镜人物和台词。</p>
      )}
      <div className="mc-info mc-line">
        <span>
          {
            items.filter((i) => i.art || (i.original && d.images[i.original.id]))
              .length
          }{" "}
          张图片替换 · {todoShots.length} 段待生成 ·{" "}
          {affected.length - todoShots.length} 段处理中或待验收 ·{" "}
          {shots.length - affected.length} 段保留 ·{" "}
          {!todoShots.length
            ? "暂无待提交视频"
            : production.channelLabel + " · 提交前核价"}
        </span>
        <StudioButton onClick={() => show(!compare)}>
          {compare ? "折叠对比" : "展开对比"}
        </StudioButton>
      </div>
      {items.some((item) => item.photo || d.photos[item.id]) && (
        <p>真人照片只用于 AI 定妆，未应用的照片不会替换原角色。</p>
      )}
      {(d.brief || d.intro) && (
        <p>客户资料随画布另存。仅下方已变更的提示词会应用到镜头。</p>
      )}
      <ReplacementChanges changes={studio.plan?.changes ?? []} src={studio.src} />
      {d.company.trim() && d.company.trim() !== d.original.trim() &&
        !studio.plan?.changes.some(c => c.matches.some(m =>
          m.from === d.original.trim() && m.to === d.company.trim())) && (
          <p>未匹配到母版公司原文，请检查原文。</p>
        )}
      {items
        .filter((i) => i.art)
        .map((i) => (
          <div className="mc-line" key={i.id}>
            {i.original && <img height="56" alt="" src={img(i.original)} />} →{" "}
            <img height="56" alt="" src={img(i.art!)} />
            {name(i)}
          </div>
        ))}
      {pictures
        .filter((n) => d.images[n.data.outputAssets![0].id])
        .map((n) => (
          <div className="mc-line" key={n.id}>
            <img height="56" alt="" src={img(n.data.outputAssets![0])} /> →{" "}
            <img
              height="56"
              alt=""
              src={img(d.images[n.data.outputAssets![0].id])}
            />
            {n.data.label}
          </div>
        ))}
      {shots.map((n) => {
        const report = reports[n.id];
        if (!report) return null;
        return (
          <details key={n.id} open={compare}>
            <summary>
              {studio.status(n) ?? (approved(n) ? "已采用" : affected.includes(n) ? "待生成" : "保留")}
              　{n.data.label} · {report.after.duration} 秒 · {report.after.refs.length} 张参考图
            </summary>
            <ShotCheck report={report} />
            <ShotDiff report={report} url={img} />
            <StudioButton onClick={() => edit(n.id)}>编辑与验收本镜</StudioButton>
          </details>
        );
      })}
    </>
  );
}
