import { useRef, useState } from "react";
import { planRecast, recast, type RecastChoices } from "@shared/studio-forms";
import type { Item } from "@shared/studio-library";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

const formLabel = (i: Item) => i.kind === "角色" ? "基础形象" : i.name;

export function MissingAssets({ studio, castOnly }: { studio: CustomStudioController; castOnly?: boolean }) {
  const list = studio.missing.filter(i => !castOnly || i.kind === "角色" || i.kind === "造型");
  if (!list.length) return null;
  return (
    <div className="mc-line">
      {list.map(i => {
        const owner = i.owner && studio.get(i.owner);
        return (
          <StudioButton key={i.id} className="st-repair" onClick={() => studio.editAsset(i)}>
            {studio.needsImage(i) ? "去补图" : "指定角色"} · {owner && studio.name(owner) + " / "}{studio.name(i)}
          </StudioButton>
        );
      })}
    </div>
  );
}

export function RecastPanel({ item, studio }: { item: Item; studio: CustomStudioController }) {
  const { src, d, items, art, name, img, needsImage, unreadable } = studio;
  const [target, setTarget] = useState("");
  const [choices, setChoices] = useState<RecastChoices>({});
  const actors = items.filter(i => i.kind === "角色" && i.id !== item.id);
  const actor = actors.find(i => i.id === target);
  const plan = actor && planRecast(src, d, item.id, actor.id, choices, unreadable);
  const upload = useRef<HTMLInputElement>(null);
  const pending = useRef<{ source: Item; destination?: Item } | null>(null);

  function choose(id: string, value: string | null) {
    setChoices(prev => ({ ...prev, [id]: value }));
  }

  function thumbnail(i?: Item) {
    return i && !needsImage(i)
      ? <img src={img(art(i)!)} alt={formLabel(i)} />
      : <span className="st-empty-image" aria-hidden="true">＋</span>;
  }

  function fill(file?: File) {
    const row = pending.current;
    if (!row || !file) return;
    studio.uploadImage(file, asset => {
      const dest: Item = row.destination ?? {
        id: crypto.randomUUID(), name: row.source.name, kind: "造型", owner: target,
      };
      studio.update(dest, { art: asset });
      choose(row.source.id, dest.id);
      studio.say("使用图已上传 · " + name(dest));
    });
  }

  function apply() {
    const result = recast(src, d, item.id, target, choices, unreadable);
    studio.patch(result.patch);
    studio.move(3);
    studio.openItem(target);
    studio.say("已替换 " + result.count + " 镜" +
      (result.missing.length ? " · 待补图 " + result.missing.join("、") : " · 使用图齐全"));
  }

  return (
    <section className="st-recast" aria-label="全片换人">
      <label>
        全片替换为
        <select value={actor?.id ?? ""} onChange={e => {
          setTarget(e.target.value);
          setChoices({});
        }}>
          <option value="">{actors.length ? "选择其他角色" : "请先新增其他角色"}</option>
          {actors.map(a => <option key={a.id} value={a.id}>{name(a)}</option>)}
        </select>
      </label>
      {plan && actor && (!plan.rows.length ? <p>该角色还没有绑定视频镜头。</p> : <>
        <h4>原角色形态 → 新角色形态<small>{name(item)} → {name(actor)}</small></h4>
        <input hidden className="mc-hidden-input" type="file" ref={upload}
          accept="image/png,image/jpeg,image/webp" onChange={e => {
            fill(e.currentTarget.files?.[0]);
            e.currentTarget.value = "";
          }} />
        {plan.rows.map(row => {
          const { source, choice, destination, keep, missing } = row;
          const label = formLabel(source);
          return (
            <div key={source.id} className="st-map-row" data-missing={missing || undefined}>
              <div className="st-map-source">
                {thumbnail(source)}
                <span>{label}<small>{row.uses} 镜</small></span>
              </div>
              <span aria-hidden="true">→</span>
              <div className="st-map-target">
                {thumbnail(destination)}
                <div>
                  <select aria-label={label + " 的目标形态"}
                    value={choice === null ? "new" : destination ? "id:" + choice : ""}
                    onChange={e => choose(source.id, e.target.value === "new" ? null : e.target.value.slice(3))}>
                    {!destination && choice !== null && <option disabled value="">请手动选择</option>}
                    <option value={"id:" + source.id}>保留原形态</option>
                    {plan.options.map((i, j) => (
                      <option key={i.id} value={"id:" + i.id}>
                        {j + 1} · {formLabel(i)}{needsImage(i) ? " · 缺图" : ""}
                      </option>
                    ))}
                    {source.kind === "造型" && <option value="new">新建 · {label}</option>}
                  </select>
                  {missing ? (
                    <StudioButton className="st-repair" aria-label={"为" + label + "补图"}
                      onClick={() => { pending.current = row; upload.current?.click(); }}>
                      缺图 · 上传使用图
                    </StudioButton>
                  ) : (
                    <small>{keep ? "沿用原图" : !destination ? "待选择" :
                      Object.hasOwn(choices, source.id) ? "手动指定" :
                      source.kind === "角色" ? "基础形象" : "同名匹配"}</small>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {plan.errors.map((e, j) => <p key={j} role="alert">{e}</p>)}
        <div className="mc-line">
          <StudioButton primary disabled={!plan.changed.length || !!plan.errors.length || !studio.ready}
            onClick={() => void studio.attempt(async () => apply())}>
            应用映射 · {plan.changed.length} 镜
          </StudioButton>
          <StudioButton onClick={() => setChoices({})}>恢复自动匹配</StudioButton>
        </div>
        <small>保留项沿用原引用。缺图可先存入草稿，补齐后才能生成相关镜头。</small>
      </>)}
    </section>
  );
}
