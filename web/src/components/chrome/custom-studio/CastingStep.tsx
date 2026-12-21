import { cues, family } from "@shared/studio-forms";
import { ShotCheck, ShotDiff } from "./ShotCheck";
import { FileUploadControl, RefChooser, StudioButton } from "./StudioControls";
import { FORM_TRANSITION_METHODS } from "./studioHelpers";
import type { CustomStudioController } from "./useCustomStudio";

export function CastingStep({ studio }: { studio: CustomStudioController }) {
  const {
    pro,
    shots,
    shot,
    ready,
    attempt,
    ai,
    move,
    production,
    choose,
    refs,
    assign,
    items,
    get,
    art,
    name,
    img,
    d,
    patch,
    formInfo,
    videos,
    approved,
  } = studio;

  const report = shot && studio.reports[shot.id];
  const edit = shot && d.shotEdits?.[shot.id];
  const duration = edit?.duration ?? shot?.data.durationSec ?? 15;
  const state = shot && studio.status(shot);
  const locked = !!shot && !studio.queueable.includes(shot) && !approved(shot) && state !== "待审核";
  return (
    <>
      <div className="mc-line">
        <StudioButton
          primary
          disabled={!shots.length || !ready}
          onClick={() => void attempt(() => ai("cast"))}
        >
          {pro ? "AI 智能编排" : "AI 匹配角色与场景"}
        </StudioButton>
        <StudioButton onClick={() => move(2)}>编辑剧本</StudioButton>
      </div>
      <small>
        在工坊内核价、提交和审核。生产中心可设置默认模型、对比与回退版本。
      </small>
      {production.records("cast:" + (shots[0]?.id ?? ""))}
      {shot && (
        <>
          <select
            aria-label="选择出镜镜头"
            value={shot.id}
            onChange={(e) =>
              choose(shots.findIndex((a) => a.id === e.target.value))
            }
          >
            {shots.map((n) => (
              <option key={n.id} value={n.id}>
                {n.data.label} · {studio.reports[n.id]?.after.refs.length ?? refs(n.id).length} 图 · {studio.status(n) ?? (approved(n) ? "已通过" : "未提交")}
              </option>
            ))}
          </select>
          <div className="mc-two">
            <label>本镜时长（秒）
              <input type="number" min="1" step="1" value={duration}
                onChange={e => studio.editShot(shot.id, { duration: Number(e.target.value) })} />
            </label>
            <label>本镜模型{production.select("video", "video:" + shot.id)}</label>
          </div>
          {report && <ShotCheck report={report} />}
          <article>
            <h4>
              本镜参考顺序
              <small>点击 × 解除引用，增删后请核对剧本中的图片编号</small>
            </h4>
            <RefChooser
              list={refs(shot.id)}
              options={items}
              onChange={(v) => assign(shot.id, v)}
              getItem={get}
              resolveArt={art}
              resolveName={name}
              assetUrl={img}
            />
            {shot.data.inputAssets?.map((a, j, all) => {
              if (a.kind !== "image") return null;
              const inline = edit?.inline ?? {};
              const asset = inline[j] === undefined ? (d.images[a.id] ?? a) : inline[j];
              const number = refs(shot.id).length + 1 + all.slice(0, j).filter((x, k) =>
                x.kind === "image" && inline[k] !== null).length;
              return (
                <div className="mc-line" key={j}>
                  {asset ? <>
                    <img src={img(asset)} width="40" height="40" alt={asset.name} />
                    <small>@图片{number} · 随镜附图 · {asset.name}</small>
                    <StudioButton onClick={() => studio.editShot(shot.id, { inline: { ...inline, [j]: null } })}>移除附图</StudioButton>
                  </> : <small>附图已移除 · {a.name}</small>}
                  <FileUploadControl label="替换本镜附图" accept="image/jpeg,image/png,image/webp"
                    onFile={file => studio.uploadImage(file, asset => studio.editShot(shot.id, { inline: { ...inline, [j]: asset } }))} />
                  {inline[j] !== undefined && <StudioButton onClick={() => {
                    const next = { ...inline };
                    delete next[j];
                    studio.editShot(shot.id, { inline: next });
                  }}>恢复附图</StudioButton>}
                </div>
              );
            })}
            {items
              .filter((a) => a.kind === "角色")
              .map((a) => {
                const group = family(items, a.id);
                const ids = refs(shot.id);
                const own = ids.filter((id) => group.some((i) => i.id === id));
                const active = cues(shot, d);
                const current = active[a.id];
                if (!own.length || (group.length < 2 && !current)) return null;
                const cue = current ?? {
                  from: own[0],
                  to: own[0],
                  start: 0,
                  end: Math.min(3, duration),
                  method: "自然变身",
                };
                const changing = cue.from !== cue.to;
                const apply = (v: typeof cue) => {
                  const selected = [...new Set([v.from, v.to])];
                  const list = ids.flatMap((id) =>
                    !own.includes(id) ? [id] : selected.splice(0, 1),
                  );
                  list.push(...selected);
                  patch({
                    refs: { ...d.refs, [shot.id]: list },
                    forms: {
                      ...d.forms,
                      [shot.id]: { ...active, [a.id]: v },
                    },
                  });
                };
                const options = group.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.id === a.id ? "基础形象" : i.name}
                    {!art(i) ? " · 待补图" : ""}
                  </option>
                ));
                return (
                  <article key={a.id}>
                    <h4>{name(a)} · 角色形态</h4>
                    <div className="mc-line">
                      <label>
                        起始形态
                        <select
                          value={cue.from}
                          onChange={(e) =>
                            apply({
                              ...cue,
                              from: e.target.value,
                              to: changing ? cue.to : e.target.value,
                            })
                          }
                        >
                          {options}
                        </select>
                      </label>
                      <label>
                        结束形态
                        <select
                          value={cue.to}
                          onChange={(e) => apply({ ...cue, to: e.target.value })}
                        >
                          {options}
                        </select>
                      </label>
                      {!current && (
                        <StudioButton onClick={() => apply(cue)}>
                          固定本镜形态
                        </StudioButton>
                      )}
                    </div>
                    {changing && (
                      <div className="mc-line">
                        <label>
                          切换方式
                          <select
                            value={cue.method}
                            onChange={(e) =>
                              apply({ ...cue, method: e.target.value })
                            }
                          >
                            {FORM_TRANSITION_METHODS.map((m) => (
                              <option key={m}>{m}</option>
                            ))}
                          </select>
                        </label>
                        {(["start", "end"] as const).map((k) => (
                          <label key={k}>
                            {k === "start" ? "开始" : "结束"}（秒）
                            <input
                              type="number"
                              min={0}
                              max={duration}
                              step="0.1"
                              value={cue[k]}
                              onChange={(e) =>
                                apply({ ...cue, [k]: Number(e.target.value) })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    )}
                    <small>
                      结束形态不同即在镜头内切换。设置后将合并本镜该角色的引用，请核对图片编号。
                    </small>
                  </article>
                );
              })}
            {formInfo(shot).rows.map((row) => (
              <p key={row}>{row}</p>
            ))}
            {Object.keys(cues(shot, d)).length > 0 && (
              <StudioButton
                onClick={() => patch({ forms: { ...d.forms, [shot.id]: {} } })}
              >
                清除本镜形态规则，保留图片
              </StudioButton>
            )}
            <StudioButton
              onClick={() => {
                const links = { ...d.refs };
                delete links[shot.id];
                const forms = { ...d.forms };
                const renames = { ...d.renames };
                delete forms[shot.id];
                delete renames[shot.id];
                const shotEdits = { ...d.shotEdits, [shot.id]: { ...edit, inline: undefined } };
                patch({ refs: links, forms, renames, shotEdits });
              }}
            >
              恢复原引用
            </StudioButton>
            <textarea
              aria-label="本镜提示词"
              rows={8}
              value={d.scripts[shot.id] ?? shot.data.prompt ?? ""}
              onChange={(e) =>
                patch({
                  scripts: { ...d.scripts, [shot.id]: e.target.value },
                })
              }
            />
          </article>
          {report && <details><summary>查看改动前后对比</summary><ShotDiff report={report} url={img} /></details>}
          <div className="mc-line">
            <StudioButton primary disabled={!report || !!report.errors.length || locked || !!studio.pending || !!studio.suggest} onClick={() => videos([shot])}>
              {state || d.videos?.[shot.id] ? "单镜重跑并核价" : "生成本镜视频"}
            </StudioButton>
            <small>
              {approved(shot) ? "验收通过" : state ?? "先核对参考图和时长"}
            </small>
          </div>
          {production.records("video:" + shot.id)}
        </>
      )}
    </>
  );
}
