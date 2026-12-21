import { useState } from "react";
import { planSceneReplace, replaceScene } from "@shared/studio-coordination";
import type { Item } from "@shared/studio-library";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

export function SceneReplacePanel({
  item,
  studio,
}: {
  item: Item;
  studio: CustomStudioController;
}) {
  const { src, d, items, patch, name, openItem, say, attempt } = studio;
  const [target, setTarget] = useState("");
  const others = items.filter((i) => i.kind === "场景" && i.id !== item.id);
  if (!others.length) return null;

  const preview = target
    ? (() => {
        try {
          return planSceneReplace(src, d, item.id, target);
        } catch {
          return null;
        }
      })()
    : null;

  return (
    <details className="mc-info">
      <summary>跨镜替换此场景（保留图序与词替换）</summary>
      <div className="mc-line">
        <select
          aria-label="选择新场景"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">选择替换为哪个场景</option>
          {others.map((s) => (
            <option key={s.id} value={s.id}>
              {name(s)}
            </option>
          ))}
        </select>
        <StudioButton
          primary
          disabled={!preview || !preview.changed.length || preview.errors.length > 0}
          onClick={() =>
            void attempt(async () => {
              const result = replaceScene(src, d, item.id, target);
              patch(result.patch);
              setTarget("");
              openItem(target);
              say(
                `已跨镜替换 ${result.count} 段视频中的场景，参考图顺序已保留` +
                  (result.affectedStoryboards.length
                    ? `；另有 ${result.affectedStoryboards.length} 张关联分镜图建议重绘`
                    : ""),
              );
            })
          }
        >
          确认全局替换
        </StudioButton>
      </div>
      {preview && (
        <small>
          {preview.errors.length
            ? preview.errors.join("；")
            : preview.changed.length
              ? `将同步更新 ${preview.changed.length} 段视频（${preview.changed.map((s) => s.n.data.label).join("、")}），不改变 @图片 编号。` +
                (preview.affectedStoryboards.length
                  ? ` 受牵连分镜图：${preview.affectedStoryboards.map(name).join("、")}。`
                  : "")
              : "当前没有视频镜头直接引用此场景。"}
        </small>
      )}
    </details>
  );
}
