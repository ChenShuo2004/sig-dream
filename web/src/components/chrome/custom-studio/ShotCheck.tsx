import type { ShotReport, ShotSnapshot } from "@shared/studio-preflight";
import type { AssetRef } from "@shared/types";

export function ShotCheck({ report }: { report: ShotReport }) {
  return (
    <div className="mc-info" aria-live="polite">
      <strong>
        本镜体检 · {report.after.refs.length}{report.limit != null ? " / " + report.limit : ""} 张参考图
        {report.errors.length ? " · " + report.errors.length + " 项需修复" : " · 可用"}
      </strong>
      {report.errors.map(e => <p key={e} role="alert">{e}</p>)}
      {report.warnings.map(e => <p key={e}>请复核 · {e}</p>)}
    </div>
  );
}

export function ShotDiff({ report, url }: { report: ShotReport; url: (a: AssetRef) => string }) {
  const { before, after } = report;
  function side(title: string, s: ShotSnapshot) {
    return (
      <section className="mc-diff-side">
        <h4>{title} · {s.duration} 秒 · {s.refs.length} 图</h4>
        <div className="mc-line">
          {s.refs.map(({ asset, name }, j) => {
            const a = before.refs[j], b = after.refs[j];
            const diff = a?.name !== b?.name || a?.asset?.id !== b?.asset?.id || a?.asset?.relativePath !== b?.asset?.relativePath;
            return (
              <span key={j} className={diff ? "mc-diff-change" : undefined}>
                {asset && <img alt={name} height="32" width="36" src={url(asset)} />}
                {j + 1} · {name}
              </span>
            );
          })}
        </div>
        {(["plot", "dialogue", "prompt"] as const).map(field =>
          field === "prompt" || before[field] || after[field] ? (
            <div key={field} className={before[field] !== after[field] ? "mc-diff-change" : undefined}>
              <small>{{ plot: "剧情", dialogue: "台词", prompt: "提示词" }[field]}</small>
              <p className="mc-pre-wrap">{s[field] || "无"}</p>
            </div>
          ) : null,
        )}
      </section>
    );
  }
  return <div className="mc-two">{side("原母版", before)}{side("当前草稿", after)}</div>;
}
