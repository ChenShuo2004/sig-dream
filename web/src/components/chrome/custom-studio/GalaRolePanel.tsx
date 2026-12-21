import type { GalaDraft } from "@shared/gala-role";
import type { Item } from "@shared/studio-library";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

export function GalaRolePanel({
  item,
  studio,
}: {
  item: Item;
  studio: CustomStudioController;
}) {
  const { roleSpec, roleStyle, rolePhoto, studies, studyKey, update, say } =
    studio;
  const spec = roleSpec(item);
  const style = roleStyle(item);
  const photo = rolePhoto(item);
  const info = style && studies[studyKey(style, "style")];
  const portrait = photo && studies[studyKey(photo, "photo")];
  const pending = (style && !info) || (photo && !portrait);
  const edit = (galaPatch: Partial<GalaDraft>) =>
    update(item, { gala: { ...item.gala, ...galaPatch } });

  return (
    <section className="mc-gala">
      <h4>
        年会角色定妆 <small>cs-aigc-video · 3:4 双造型三视图</small>
      </h4>
      <small>
        本机分析 · 确认生成前不发送图片
        {info?.note || portrait?.note ? " · 已合并项目美术笔记" : ""}
      </small>
      {(
        [
          ["真人特征", photo, portrait],
          ["母版风格", style, info],
        ] as const
      ).map(([label, asset, data]) => (
        <p key={label}>
          <strong>{label}</strong>　
          {!asset
            ? "未添加"
            : !data
              ? "正在分析…"
              : (data.note ?? "") +
                (data.text || "本机分析不可用，可手动补充。")}
        </p>
      ))}
      <label>
        职业与岗位
        <input
          placeholder="选填，例如技术负责人"
          value={item.gala?.job ?? ""}
          onChange={(e) => edit({ job: e.target.value })}
        />
      </label>
      <div className="mc-two">
        <label>
          上排 · 工作装
          <textarea
            rows={2}
            placeholder={(!item.gala?.job && info?.work) || "按职业或母版设计"}
            value={item.gala?.work ?? ""}
            onChange={(e) => edit({ work: e.target.value })}
          />
        </label>
        <label>
          下排 · 年会礼服
          <textarea
            rows={2}
            placeholder={(!item.gala?.job && info?.formal) || "按母版设计礼服"}
            value={item.gala?.formal ?? ""}
            onChange={(e) => edit({ formal: e.target.value })}
          />
        </label>
      </div>
      <div className="mc-line">
        <strong>生图提示词</strong>
        <small>
          {spec.isManual ? "手动稿" : "自动稿"} · {spec.prompt.length} 字
        </small>
        <StudioButton
          disabled={!!pending}
          onClick={() =>
            void navigator.clipboard.writeText(spec.prompt).then(
              () => say("已复制定妆提示词"),
              () => say("请选中文字复制"),
            )
          }
        >
          复制提示词
        </StudioButton>
        <StudioButton
          disabled={!item.gala?.manual}
          onClick={() => edit({ manual: undefined })}
        >
          恢复自动稿
        </StudioButton>
      </div>
      <textarea
        rows={8}
        aria-label="年会定妆生图提示词"
        readOnly={!!pending}
        value={spec.prompt}
        onChange={(e) => edit({ manual: { key: spec.key, text: e.target.value } })}
      />
      <small>
        更换图片或修改角色参数后自动重写。生成前请核对五官、材质和两套服装。
      </small>
      {item.gala?.manual && !spec.isManual && (
        <details>
          <summary>查看上一次手动稿</summary>
          <pre className="mc-pre-wrap">{item.gala.manual.text}</pre>
        </details>
      )}
    </section>
  );
}
