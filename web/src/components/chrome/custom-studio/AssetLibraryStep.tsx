import { useEffect, useRef, useState } from "react";
import { Slider } from "open-design-ui/slider";
import { roleName } from "@shared/master-custom";
import { MissingAssets, RecastPanel } from "./RecastPanel";
import { SceneReplacePanel } from "./SceneReplacePanel";
import { kinds, type Item, type Kind } from "@shared/studio-library";
import { useAppStore } from "../../../store/useAppStore";
import { GalaRolePanel } from "./GalaRolePanel";
import { RefChooser, StudioButton } from "./StudioControls";
import type { AssetSlotField } from "./studioHelpers";
import type { CustomStudioController } from "./useCustomStudio";

function AssetItemEditor({
  item,
  studio,
}: {
  item: Item;
  studio: CustomStudioController;
}) {
  const {
    project,
    d,
    set,
    patch,
    items,
    shots,
    refs,
    art,
    name,
    get,
    img,
    production,
    busy,
    ready,
    attempt,
    say,
    update,
    replace,
    pick,
    select,
    library,
    move,
    openItem,
    add,
    ai,
    remove,
  } = studio;

  const imageInputs = useRef<
    Partial<Record<AssetSlotField, HTMLInputElement | null>>
  >({});

  const [previewStrength, setPreviewStrength] = useState<number | null>(null);
  const strengthValue = previewStrength ?? item.strength ?? 85;

  const photoLabel = item.kind === "角色" ? "上传真人照" : "上传参考照片";
  const photo = item.photo ?? d.photos[item.id];
  const out = art(item);
  const candidate = production.history.find(
    (v) =>
      v.action === "style" &&
      v.ids[0] === item.id &&
      v.state === "待审核" &&
      v.asset?.kind === "image",
  )?.asset;
  const uses = shots.filter((n) => refs(n.id).includes(item.id));
  const costumes = items.filter((a) => a.kind === "造型" && a.owner === item.id);
  const slots = [
    ["styleRef", "风格母版", item.styleRef ?? item.original],
    ["photo", photoLabel, photo],
    ["art", "使用图", out],
  ] as const;

  function receive(field: AssetSlotField, label: string, file?: File) {
    if (!file || production.sending || busy) return;
    void attempt(async () => {
      if (!/\.(png|jpe?g|webp)$/i.test(file.name)) {
        throw Error("请选择 JPG、PNG 或 WebP 图片");
      }
      const asset = await useAppStore.getState().uploadAsset(project, file);
      if (asset.kind !== "image") throw Error("请选择图片");
      set((old) => ({
        ...old,
        items: {
          ...old.items,
          [item.id]: { ...(old.items?.[item.id] ?? item), [field]: asset },
        },
      }));
      say(label + "已上传 · " + file.name);
    });
  }

  return (
    <article key={item.id}>
      <h4>
        {name(item)}
        <small>{uses.length} 段视频直接引用</small>
      </h4>
      {item.kind === "角色" && <RecastPanel item={item} studio={studio} />}
      {item.kind === "场景" && <SceneReplacePanel item={item} studio={studio} />}
      <div className="st-photos">
        {slots.map(([field, label, asset]) => (
          <div key={field}>
            <input
              hidden
              className="mc-hidden-input"
              ref={(el) => {
                imageInputs.current[field] = el;
              }}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                receive(field, label, file);
              }}
            />
            <StudioButton
              className="st-photo-picker"
              aria-label={label + "，点击或拖入图片"}
              onClick={() => imageInputs.current[field]?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                receive(field, label, e.dataTransfer.files[0]);
              }}
            >
              {asset ? (
                <img src={img(asset)} alt={label + " · " + asset.name} />
              ) : (
                <>
                  ＋<small>点击或拖入图片</small>
                </>
              )}
            </StudioButton>
            <small>{label}</small>
          </div>
        ))}
      </div>
      <small>
        左侧控制生成风格，中间提供内容参考，右侧直接用于分镜。支持
        JPG、PNG、WebP。
      </small>
      {item.kind === "角色" && <GalaRolePanel item={item} studio={studio} />}
      {candidate && (
        <div className="mc-line">
          <img height="68" src={img(candidate)} alt="生成预览" />
          <small>{production.testMode ? "测试模式 · 仅供预览" : "生成预览 · 待审核，可在版本记录中应用"}</small>
        </div>
      )}
      <div className="mc-line">
        <StudioButton onClick={() => imageInputs.current.photo?.click()}>
          {photoLabel}
        </StudioButton>
        <StudioButton onClick={() => imageInputs.current.art?.click()}>
          直接换图
        </StudioButton>
        {item.styleRef && (
          <StudioButton onClick={() => update(item, { styleRef: undefined })}>
            重置风格母版
          </StudioButton>
        )}
        {photo && (
          <StudioButton
            onClick={() => {
              const photos = { ...d.photos };
              delete photos[item.id];
              patch({
                photos,
                items: { ...d.items, [item.id]: { ...item, photo: undefined } },
              });
            }}
          >
            清除参考
          </StudioButton>
        )}
        <StudioButton onClick={() => select(pick ? "" : item.id)}>
          素材库
        </StudioButton>
        {out && out !== item.original && (
          <StudioButton
            onClick={() => {
              update(item, { art: undefined });
              if (item.original) replace(item.original.id);
            }}
          >
            {item.original ? "恢复原图" : "清除使用图"}
          </StudioButton>
        )}
      </div>
      {pick === item.id && (
        <select
          value=""
          onChange={(e) => {
            update(item, {
              art: library?.find((a) => a.id === e.target.value),
            });
            select("");
          }}
        >
          <option value="">选择项目图片</option>
          {library
            ?.filter((a) => a.kind === "image")
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      )}
      <div className="mc-two">
        <label>
          {item.kind === "角色" ? "角色称呼" : "名称"}
          <input
            value={
              item.kind === "角色"
                ? (d.roles[item.id] ?? roleName(item.name))
                : item.name
            }
            onChange={(e) =>
              item.kind === "角色"
                ? patch({ roles: { ...d.roles, [item.id]: e.target.value } })
                : update(item, { name: e.target.value })
            }
          />
        </label>
        <label>
          素材分类
          <select
            disabled={!!costumes.length}
            value={item.kindSource === "fallback" ? "" : item.kind}
            onChange={(e) => {
              const k = e.target.value as Kind;
              update(item, { kind: k, kindSource: "manual", owner: undefined, parts: undefined });
              move(3 + kinds.indexOf(k));
              openItem(item.id);
            }}
          >
            {item.kindSource === "fallback" && <option disabled value="">待确认（暂列分镜图）</option>}
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      {item.kind === "角色" && (
        <div className="mc-line">
          {costumes.map((a) => (
            <StudioButton key={a.id} onClick={() => studio.editAsset(a)}>
              {a.name}{studio.needsImage(a) ? " · 待补图" : ""}
            </StudioButton>
          ))}
          <StudioButton onClick={() => add("造型", item.id)}>
            ＋ 新增造型
          </StudioButton>
          {out && (
            <StudioButton
              disabled={busy}
              onClick={() => void attempt(() => studio.splitDualLook(item))}
            >
              本地拆出上/下排单造型（0积分）
            </StudioButton>
          )}
        </div>
      )}
      {item.kind === "造型" && (
        <label>
          所属角色
          <select
            value={item.owner ?? ""}
            onChange={(e) => update(item, { owner: e.target.value })}
          >
            <option value="">请选择人物</option>
            {items
              .filter((a) => a.kind === "角色")
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {name(a)}
                </option>
              ))}
          </select>
        </label>
      )}
      {item.kind === "场景" && (
        <input
          placeholder="同组场景名称，如 办公室 · 正向机位"
          value={item.group ?? ""}
          onChange={(e) => update(item, { group: e.target.value })}
        />
      )}
      {item.kind === "分镜图" && (
        <>
          <div className="mc-line">
            画面元素
            <StudioButton
              disabled={!out}
              onClick={() => void attempt(() => ai("detect", item))}
            >
              AI 识别元素
            </StudioButton>
          </div>
          <RefChooser
            list={item.parts ?? []}
            options={items.filter((a) => a.kind !== "分镜图")}
            onChange={(parts) => update(item, { parts })}
            getItem={get}
            resolveArt={art}
            resolveName={name}
            assetUrl={img}
          />
        </>
      )}
      <div className="st-strength">
        <small>风格匹配 · {strengthValue}%（提示词）</small>
        <Slider
          label="风格匹配"
          min={0}
          max={100}
          step={1}
          value={item.strength ?? 85}
          onPreview={(next) => setPreviewStrength(next)}
          onCommit={(next) => {
            setPreviewStrength(null);
            update(item, { strength: next });
          }}
        />
      </div>
      <textarea
        rows={2}
        placeholder="描述造型、材质或局部替换要求，未指定部分沿用母版"
        value={item.note ?? ""}
        onChange={(e) => update(item, { note: e.target.value })}
      />
      <div className="mc-line">
        <StudioButton
          primary
          disabled={
            !ready ||
            (item.kind === "造型" &&
              !items.some((a) => a.id === item.owner && art(a)))
          }
          onClick={() => void attempt(() => ai("style", item))}
        >
          {item.art ? "重新生成" : "生成同风格图"}
        </StudioButton>
        <StudioButton onClick={() => move(8)}>安排出镜</StudioButton>
      </div>
      {production.records("style:" + item.id)}
      {item.kind === "分镜图" && production.records("detect:" + item.id)}
      <details>
        <summary>移出同款画布</summary>
        <p>
          将移除引用，原母版保留。请同步检查台词与图片编号。有关联造型时先调整造型归属。
        </p>
        <StudioButton disabled={!!costumes.length} onClick={() => remove(item)}>
          确认移出
        </StudioButton>
      </details>
    </article>
  );
}

export function AssetLibraryStep({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const {
    step,
    pro,
    kind,
    group,
    matches,
    selected,
    search,
    filter,
    add,
    move,
    name,
    get,
    art,
    img,
    shots,
    refs,
    openItem,
    select,
  } = studio;

  const gallery = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gallery.current?.scrollTo(0, 0);
  }, [step, search]);

  function scrollLibrary(direction: number) {
    const list = gallery.current;
    if (list) {
      list.scrollBy({
        left: direction * list.clientWidth,
        behavior: "smooth",
      });
    }
  }

  return (
    <>
      <div className="mc-line st-library-tools">
        <StudioButton primary onClick={() => add(kind)}>
          ＋ 新增{kind}
        </StudioButton>
        <small>共 {group.length} 项</small>
        {step === 3 && (
          <StudioButton onClick={() => move(8)}>智能编排戏份 →</StudioButton>
        )}
      </div>
      {(step === 3 || step === 4) && <MissingAssets studio={studio} castOnly />}
      <div className="st-grid">
        <section className="st-browser">
          <div className="st-search">
            <input
              type="search"
              aria-label="搜索名称或编号"
              placeholder="搜索名称或编号"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
            {pro && matches.length > 1 && (
              <>
                <StudioButton
                  aria-label="向前浏览素材"
                  onClick={() => scrollLibrary(-1)}
                >
                  ‹
                </StudioButton>
                <StudioButton
                  aria-label="向后浏览素材"
                  onClick={() => scrollLibrary(1)}
                >
                  ›
                </StudioButton>
              </>
            )}
          </div>
          <div className="st-assets" ref={gallery}>
            {!matches.length && !!group.length && <small>没有匹配的素材</small>}
            {matches.map((a) => {
              const label = name(a);
              const code = label.match(
                /^(\d+(?:-\d+)+|角色\s*\d+)\s*[·:：]\s*(.+)$/,
              );
              const owner =
                (a.owner && get(a.owner) && name(get(a.owner)!)) ||
                a.group;
              const meta = studio.needsImage(a)
                ? [owner, "待补图"].filter(Boolean).join(" · ")
                : owner || (a.art
                    ? "已换图"
                    : shots.filter((n) => refs(n.id).includes(a.id)).length +
                      " 段视频");
              return (
                <StudioButton
                  key={a.id}
                  data-missing={studio.needsImage(a) || undefined}
                  title={label + " · " + meta}
                  aria-label={label + " · " + meta}
                  aria-pressed={a.id === selected?.id}
                  onClick={() => {
                    openItem(a.id);
                    select("");
                  }}
                >
                  {!studio.needsImage(a) ? <img src={img(art(a)!)} alt="" /> : <b>＋</b>}
                  <span className="st-caption">
                    <span className="st-title">{code?.[2] ?? label}</span>
                    <small>
                      {code && <span>{code[1]}</span>}
                      <span>{a.kindSource === "fallback" ? "分类待确认" : meta}</span>
                    </small>
                  </span>
                </StudioButton>
              );
            })}
          </div>
        </section>
        {selected ? (
          <AssetItemEditor key={selected.id} item={selected} studio={studio} />
        ) : (
          <aside>
            还没有{kind}。点击「新增{kind}
            」开始，或在其他素材的「素材分类」中调整归属。
          </aside>
        )}
      </div>
      <small>
        在工坊内核价、提交和审核。生产中心可设置默认模型、对比与回退版本。
      </small>
    </>
  );
}
