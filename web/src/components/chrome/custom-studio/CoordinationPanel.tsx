import { useState } from "react";
import { StudioButton } from "./StudioControls";
import type { CustomStudioController } from "./useCustomStudio";

export function ImpactMatrixCard({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const { impact, name, editAsset, edit, move } = studio;
  if (!impact) return null;

  return (
    <div className="mc-info">
      <h4>多轮变更影响总览</h4>
      <p>
        已改角色/造型 {impact.changedRoles.length} 项 · 已改场景{" "}
        {impact.changedScenes.length} 项 ·{" "}
        <strong>待重跑 {impact.needRender.length} 镜</strong> · 可直接复用跳过{" "}
        {impact.reusable.length} 镜（不重复扣费）
      </p>
      {impact.needRender.length > 0 && (
        <div className="mc-line">
          <small>受影响镜头：</small>
          {impact.needRender.map((n) => (
            <StudioButton key={n.id} onClick={() => edit(n.id)}>
              {n.data.label}
            </StudioButton>
          ))}
        </div>
      )}
      {impact.staleStoryboards.length > 0 && (
        <div className="mc-line">
          <small>受牵连原分镜图（建议先重绘防保留旧脸/旧景）：</small>
          {impact.staleStoryboards.map((item) => (
            <StudioButton key={item.id} onClick={() => editAsset(item)}>
              重绘 · {name(item)}
            </StudioButton>
          ))}
        </div>
      )}
      {impact.needRender.length > 0 && (
        <div className="mc-line">
          <StudioButton primary onClick={() => move(10)}>
            前往生产中心（仅跑 {impact.needRender.length} 镜）
          </StudioButton>
        </div>
      )}
    </div>
  );
}

export function RevisionSnapshotsCard({
  studio,
}: {
  studio: CustomStudioController;
}) {
  const { snapshots, createSnapshot, restoreSnapshot, removeSnapshot } = studio;
  const [label, setLabel] = useState("");

  return (
    <details className="mc-info">
      <summary>客户修订快照 · 已存 {snapshots.length} 版（随时回退，不删硬盘视频）</summary>
      <div className="mc-line">
        <input
          placeholder="快照名称，如：第2轮-换女架构师与新展厅"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <StudioButton
          onClick={() => {
            createSnapshot(label);
            setLabel("");
          }}
        >
          保存当前快照
        </StudioButton>
      </div>
      {snapshots.length === 0 ? (
        <small>每次客户大改前点“保存当前快照”，后续要求退回上一版角色或场景时可一键恢复。</small>
      ) : (
        snapshots.map((snap) => (
          <div className="mc-line" key={snap.id}>
            <small>
              <strong>{snap.name}</strong> ·{" "}
              {new Date(snap.time).toLocaleString("zh-CN", { hour12: false })}
            </small>
            <StudioButton onClick={() => restoreSnapshot(snap.id)}>
              恢复此版
            </StudioButton>
            <StudioButton onClick={() => removeSnapshot(snap.id)}>
              删除
            </StudioButton>
          </div>
        ))
      )}
    </details>
  );
}
