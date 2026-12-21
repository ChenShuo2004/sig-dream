import { kinds, type Item } from "@shared/studio-library";
import type { AssetRef } from "@shared/types";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

export function StudioWorkbench({ studio }: { studio: CustomStudioController }) {
  const {
    shot,
    shots,
    plan,
    refs,
    get,
    art,
    name,
    img,
    approved,
    affected,
    preview,
    view,
    move,
    choose,
    step,
    openItem,
    proposals,
    patch,
    d,
    say,
  } = studio;

  const before = shot?.data.outputAssets?.find((a) => a.kind === "video");
  const after = shot && approved(shot);
  const next = shot && plan?.draft.nodes.find((n) => n.id === shot.id);
  const relevant = shot
    ? refs(shot.id)
        .map(get)
        .filter((i): i is Item => !!i)
    : [];
  const changed = !!shot && affected.includes(shot);

  const showMedia = (output?: AssetRef, custom = false) => {
    const still = relevant.map((i) => (custom ? art(i) : i.original)).find(Boolean);
    return (
      <div className="mh-media">
        {output ? (
          <video controls preload="metadata" key={output.id} src={img(output)} />
        ) : still ? (
          <img alt="分镜参考" src={img(still)} />
        ) : (
          <span>暂无影像</span>
        )}
        <small>
          {output
            ? custom && after
              ? "已选用新视频"
              : custom
                ? "沿用原片"
                : "母版原片"
            : custom
              ? "参考图 · 尚未生成"
              : "暂无原片"}
        </small>
      </div>
    );
  };

  return (
    <section className="mh-stage">
      <div className="mh-head">
        <strong>{shot?.data.label || "待添加镜头"}</strong>
        {(["原片", "定制", "对比"] as const).map((v) => (
          <StudioButton
            key={v}
            aria-pressed={preview === v}
            onClick={() => view(v)}
          >
            {v}
          </StudioButton>
        ))}
      </div>
      <div className="mh-monitor">
        {preview !== "定制" && showMedia(before)}
        {preview !== "原片" && showMedia(after ?? (changed ? undefined : before), true)}
      </div>
      <div className="mh-head">
        <strong>分镜时间线 · {shots.length}</strong>
        <small>{studio.todoShots.length} 镜待生成</small>
        <StudioButton onClick={() => move(8)} disabled={!shot}>
          出镜编排
        </StudioButton>
      </div>
      <div className="mh-strip">
        {shots.map((n, j) => {
          const a = refs(n.id)
            .map(get)
            .find((i) => i && art(i));
          return (
            <StudioButton
              key={n.id}
              title={n.data.label}
              aria-pressed={shot?.id === n.id}
              onClick={() => {
                choose(j);
                if (step !== 2 && step !== 8) move(8);
              }}
            >
              {a && <img src={img(art(a)!)} alt="" />}
              <b>
                {String(j + 1).padStart(2, "0")} · {studio.reports[n.id]?.after.duration ?? n.data.durationSec ?? 15}s
              </b>
              <small>
                {studio.reports[n.id]?.errors.length ? "需修复" : studio.status(n) ?? (approved(n) ? "已通过" : affected.includes(n) ? "待生成" : "复用")}
              </small>
            </StudioButton>
          );
        })}
      </div>
      <div className="mh-head">
        <strong>本镜素材</strong>
        <StudioButton onClick={() => move(2)} disabled={!shot}>
          编辑提示词
        </StudioButton>
      </div>
      <div className="mh-parts">
        {relevant.map((i) => {
          const label = name(i);
          return (
            <StudioButton
              key={i.id}
              title={label}
              aria-pressed={
                studio.selected?.id === i.id && step >= 3 && step <= 7
              }
              onClick={() => {
                move(3 + kinds.indexOf(i.kind));
                openItem(i.id);
              }}
            >
              {art(i) && <img src={img(art(i)!)} alt="" />}
              <span className="mh-part-name">{label}</span>
            </StudioButton>
          );
        })}
      </div>
      {shot && (
        <p className="mh-text">
          {next?.data.prompt || shot.data.prompt || "请补充本镜提示词"}
        </p>
      )}
      {proposals.length > 0 && (
        <details>
          <summary>智能匹配 · {proposals.length} 镜可补充引用</summary>
          {proposals.map(({ n, next: nextRefs, existing }) => (
            <p key={n.id}>
              {n.data.label} ·{" "}
              {nextRefs
                .slice(existing.length)
                .map((k) => name(get(k)!))
                .join("、")}
            </p>
          ))}
          <StudioButton
            onClick={() => {
              patch({
                refs: {
                  ...d.refs,
                  ...Object.fromEntries(proposals.map((x) => [x.n.id, x.next])),
                },
              });
              say("已补充引用，请核对图序");
            }}
          >
            应用匹配到草稿
          </StudioButton>
        </details>
      )}
    </section>
  );
}
