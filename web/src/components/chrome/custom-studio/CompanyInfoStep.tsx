import { useId, useMemo } from "react";
import { companyCandidates } from "@shared/master-custom";
import { ReplacementChanges } from "./ReplacementChanges";
import { FileUploadControl, StudioButton } from "./StudioControls";
import { ADAPT_MODES } from "./studioHelpers";
import type { CustomStudioController } from "./useCustomStudio";

export function CompanyInfoStep({ studio }: { studio: CustomStudioController }) {
  const { d, title, patch, img, uploadImage, roles, pictures, items, shots } =
    studio;
  const list = useId();
  const candidates = useMemo(() => companyCandidates(studio.src), [studio.src]);
  const rules = d.textRules ?? [];
  const changes = studio.plan?.changes ?? [];

  return (
    <div className="mc-columns">
      <div>
        <label>
          作品名称
          <input
            value={d.name}
            placeholder={title}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <div className="mc-two">
          <label>
            母版公司原文
            <input
              list={list}
              placeholder="选择候选或直接填写原文"
              value={d.original}
              onChange={(e) => patch({ original: e.target.value })}
            />
            <datalist id={list}>
              {candidates.map(value => <option key={value} value={value} />)}
            </datalist>
          </label>
          <label>
            新公司名称
            <input
              value={d.company}
              placeholder="输入后联动匹配的镜头"
              onChange={(e) => patch({ company: e.target.value })}
            />
          </label>
        </div>
        {rules.map((rule, index) => {
          const from = rule.from.trim();
          const count = changes.reduce((sum, c) => sum + c.matches.filter(m =>
            m.from === from && m.to === rule.to.trim()).length, 0);
          const duplicate = !!from && ((!!d.company.trim() && d.original.trim() === from)
            || rules.some((r, j) => index !== j && r.from.trim() === from && r.to.trim()));
          return (
            <div key={index} className="st-rule">
              {(["from", "to"] as const).map(field =>
                <label key={field}>{field === "from" ? "替换原文" : "替换为"} {index + 1}
                  <input value={rule[field]} list={field === "from" ? list : undefined}
                    placeholder={field === "from" ? "品牌、简称或台词" : "输入新文案"}
                    onChange={e => patch({ textRules: rules.map((r, j) =>
                      j === index ? { ...r, [field]: e.target.value } : r) })} />
                </label>
              )}
              <StudioButton aria-label={"移除规则 " + (index + 1)}
                onClick={() => patch({ textRules: rules.filter((_, j) => j !== index) })}>移除</StudioButton>
              <small>{!from || !rule.to.trim() ? "请补全原文和替换内容" : "命中 " + count + " 处"}
                {duplicate && " · 原文重复，以最后一条有效规则为准"}</small>
            </div>
          );
        })}
        <div className="mc-line">
          <StudioButton onClick={() => patch({ textRules: [...rules, { from: "", to: "" }] })}>
            ＋ 添加替换规则
          </StudioButton>
          <small>按原文一次替换，长词优先。短词未命中时可填写完整短语。</small>
        </div>
        <ReplacementChanges changes={changes} src={studio.src} />
        <label>
          企业介绍与定制需求
          <textarea
            rows={5}
            value={d.intro}
            placeholder="公司业务、团队经历、今年的重要时刻…"
            onChange={(e) => patch({ intro: e.target.value })}
          />
        </label>
        <div className="mc-line">
          {d.logo && <img height="38" alt="企业 Logo" src={img(d.logo)} />}
          <FileUploadControl
            label="上传企业 Logo"
            accept="image/png,image/jpeg,image/webp"
            onFile={(file) => uploadImage(file, (logo) => patch({ logo }))}
          />
          {d.logo && (
            <StudioButton onClick={() => patch({ logo: undefined })}>
              移除
            </StudioButton>
          )}
          <small>作为独立备用素材，不自动覆盖画面</small>
        </div>
      </div>
      <aside>
        <div className="mc-cover">
          {(roles.length ? roles : pictures).slice(0, 6).map((n) => (
            <img key={n.id} alt="" src={img(n.data.outputAssets![0])} />
          ))}
        </div>
        <h3>
          {items.filter((a) => a.kind === "角色").length} 位角色　
          {items.filter((a) => a.kind !== "角色").length} 张其他素材　
          {shots.length} 段视频
        </h3>
        <div className="mc-line">
          {(["严格", "智能", "自由"] as const).map((m) => (
            <StudioButton
              key={m}
              aria-pressed={d.mode === m}
              onClick={() => patch({ mode: m })}
            >
              {m}
            </StudioButton>
          ))}
        </div>
        <p>{ADAPT_MODES[d.mode]}</p>
        <small>
          草稿自动保存在本机。高级编辑中可保存母版、复制或移除剧情段落。
        </small>
      </aside>
    </div>
  );
}
