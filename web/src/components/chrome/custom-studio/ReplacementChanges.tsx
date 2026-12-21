import { Fragment } from "react";
import type { Change } from "@shared/master-studio";
import type { CanvasDocument } from "@shared/types";

const fields: Record<string, string> = {
  prompt: "提示词", dialogueText: "对白", label: "名称", speakerName: "发言人",
  title: "标题", scene: "场景", visualPrompt: "剧情", dialogue: "对白",
  characters: "角色", text: "台词", camera: "运镜", lighting: "灯光",
  motionPrompt: "动作", sfxPrompt: "音效", inputAssets: "输入素材", outputAssets: "输出素材",
};

function label(path: string) {
  return path.split(".").map(part => {
    const [, key, index] = /^(\w+)(?:\[(\d+)\])?$/.exec(part) ?? [];
    const title = key === "scriptShots" ? "分镜" : key === "lines" ? "台词" : fields[key] ?? part;
    return index === undefined ? title : title + " " + (Number(index) + 1);
  }).join(" · ");
}

export function ChangeDetail({ change }: { change: Change }) {
  const { matches, before, after, field } = change;
  return (
    <p className="st-change">
      <small>{label(field)}</small>
      {matches.length ? <>
        {matches.map(({ start, from, to }, i) => (
          <Fragment key={start}>
            {before.slice(matches[i - 1]?.end ?? 0, start)}
            <del>{from}</del><ins>{to}</ins>
          </Fragment>
        ))}
        {before.slice(matches[matches.length - 1].end)}
      </> : <><del>{before}</del> → {after}</>}
    </p>
  );
}

export function ReplacementChanges({ changes, src }: { changes: Change[]; src: CanvasDocument }) {
  const labels = new Map(src.nodes.map(n => [n.id, n.data.label]));
  const count = changes.reduce((sum, c) => sum + c.matches.length, 0);
  if (!count) return null;
  return (
    <details className="st-changes">
      <summary>文字替换明细 · {count} 处</summary>
      {changes.map(c => !!c.matches.length && (
        <div key={c.id + ":" + c.field}>
          <strong>{labels.get(c.id) ?? c.id}</strong>
          <ChangeDetail change={c} />
        </div>
      ))}
    </details>
  );
}
