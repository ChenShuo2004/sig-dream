import { shotDialogue, shotScript } from "@shared/studio-shot";
import { ShotCheck, ShotDiff } from "./ShotCheck";
import { FileUploadControl, StudioButton } from "./StudioControls";
import { readScriptFileText } from "./studioHelpers";
import type { CustomStudioController } from "./useCustomStudio";

export function ScriptAdaptStep({ studio }: { studio: CustomStudioController }) {
  const {
    d,
    patch,
    shots,
    shot,
    idx,
    choose,
    ready,
    plan,
    attempt,
    prepare,
    production,
    pending,
    propose,
    candidate,
    done,
    say,
  } = studio;

  const row = shot && shotScript(studio.src, shot.id);
  const edit = shot && d.shotEdits?.[shot.id];
  const report = shot && studio.reports[shot.id];
  return (
    <>
      <div className="mc-line">
        <FileUploadControl
          label="导入剧本"
          accept=".txt,.md,.docx"
          onFile={(file) =>
            void attempt(async () => {
              const s = await readScriptFileText(file);
              if (!s.trim()) throw Error("未读到剧本正文");
              patch({ brief: s });
            })
          }
        />
        <small>DOCX / TXT / MD</small>
        <StudioButton
          disabled={!shots.length || !ready || !plan}
          onClick={() => void attempt(() => prepare())}
        >
          AI 改编剧本
        </StudioButton>
      </div>
      <textarea
        rows={3}
        placeholder="粘贴完整剧本或改编要求。导入后可准备 AI 改编，也可逐镜手动编辑。"
        value={d.brief}
        onChange={(e) => patch({ brief: e.target.value })}
      />
      <small>
        在工坊内核价、提交和审核。生产中心可设置默认模型、对比与回退版本。
      </small>
      {production.records("script:" + (shots[0]?.id ?? ""))}
      {pending && (
        <div className="mc-info mc-line">
          <StudioButton
            primary
            onClick={() => {
              patch({ scripts: pending });
              if (candidate) production.mark(candidate);
              done(true);
              propose(undefined);
              say("改编结果已应用");
            }}
          >
            应用全部改编
          </StudioButton>
          <StudioButton onClick={() => propose(undefined)}>放弃结果</StudioButton>
        </div>
      )}
      {shot && (
        <>
          <select
            aria-label="选择剧本镜头"
            value={shot.id}
            onChange={(e) =>
              choose(shots.findIndex((n) => n.id === e.target.value))
            }
          >
            {shots.map((n) => (
              <option value={n.id} key={n.id}>
                {n.data.label} · {n.data.durationSec} 秒
              </option>
            ))}
          </select>
          <div className="mc-two">
            <label>
              原镜头提示词
              <textarea readOnly rows={12} value={shot.data.prompt ?? ""} />
            </label>
            <label>
              {pending ? "AI 改编候选" : "新镜头提示词"}
              <textarea
                rows={12}
                value={
                  pending?.[shot.id] ??
                  d.scripts[shot.id] ??
                  shot.data.prompt ??
                  ""
                }
                onChange={(e) =>
                  pending
                    ? propose({
                        ...pending,
                        [shot.id]: e.target.value,
                      })
                    : patch({
                        scripts: {
                          ...d.scripts,
                          [shot.id]: e.target.value,
                        },
                      })
                }
              />
            </label>
          </div>
          {!pending && (
            <>
              {row && <label>本镜剧情
                <textarea rows={3} value={edit?.plot ?? row.visualPrompt}
                  onChange={e => studio.editShot(shot.id, { plot: e.target.value })} />
              </label>}
              <label>本镜台词
                <textarea rows={3} value={edit?.dialogue ?? shotDialogue(shot, row)}
                  placeholder="每行一句，格式为 角色：台词"
                  onChange={e => studio.editShot(shot.id, { dialogue: e.target.value })} />
              </label>
              <small>台词将同步到本镜和关联分镜。原文直接写在提示词中时，可在上方改写。</small>
              {report && <>
                <ShotCheck report={report} />
                <details><summary>查看本镜改动</summary><ShotDiff report={report} url={studio.img} /></details>
              </>}
            </>
          )}
          <div className="mc-line">
            <StudioButton
              disabled={!!pending}
              onClick={() => {
                const scripts = { ...d.scripts };
                delete scripts[shot.id];
                const shotEdits = { ...d.shotEdits };
                const inline = shotEdits[shot.id]?.inline;
                if (inline) shotEdits[shot.id] = { inline };
                else delete shotEdits[shot.id];
                patch({ scripts, shotEdits });
              }}
            >
              恢复本镜剧本与时长
            </StudioButton>
            <StudioButton disabled={idx === 0} onClick={() => choose(idx - 1)}>
              上一镜
            </StudioButton>
            <StudioButton
              disabled={idx >= shots.length - 1}
              onClick={() => choose(idx + 1)}
            >
              下一镜
            </StudioButton>
          </div>
        </>
      )}
    </>
  );
}
