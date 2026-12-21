# 母版工坊 · LibTV 与客户交付验收

## 使用流程

1. 在「母版工坊 → 生产中心」检查页头的「LibTV · 消耗积分」。引导模式和专业工作台共用同一份草稿与任务记录。
2. 在「批量客户交付」新增客户、导入 TXT / TSV，或按行粘贴。公司名必填，需求可省略。同名未创建客户取最后一行，已创建的草稿不覆盖。

   ```text
   甲公司｜年会开场，礼服造型
   乙公司｜品牌片，替换出镜人
   ```

3. 创建独立草稿并批量体检。创建时沿用当前剧本与素材。公司名称和需求是改编输入，录入本身不会改写视频。打开客户草稿后检查剧本、角色照片、造型归属和分镜引用。
4. 角色、造型、场景、道具与分镜补图使用 Seedream 5.5。视频使用 MAGI-2 全能参考，1–10 张图，4–30 秒整数，1080p。提交前核对账号、团队、参考图和任务数。自填积分单价只提供估算。文本分析和改编沿用文本服务商。
5. 「暂停本批队列」停止后续派发。已发出的任务仍可能扣费，工坊继续取回本项结果。「待核对」优先回读原任务。若未取得编号，先在 LibTV 核对，避免重复扣费。续跑、退回重做、单镜重跑都要重新核价。
6. 补图可确认使用或保留原图。视频按镜头验收，变更提示词、参考图或视频规格后重新核对。回到客户清单可见补图、体检、LibTV 任务、验收和复用进度。
7. 「本地合成」按镜头标签的自然顺序串联可用片段，采用首镜画幅、1080p、25 fps 和片段原声。全部复用原镜头的客户会在确认框中提示。输出保存到项目素材库，清单可逐份下载。导出后逐片人工核对客户身份、台词、画幅与声音。

客户清单、验收决定和草稿保存在当前浏览器或桌面应用的本地存储中。任务画布和媒体文件由项目保存。清空本地存储可能丢失清单与验收决定，找回任务结果后需重新审核。

## 通道与恢复

- 正式图片和视频只走 `server/studio-libtv.mjs`。账号、模型、画布版本或参考图审核异常时停止派发。通用执行器拒绝直接运行正式任务。
- 在生产中心显式切换「sig-dream · 测试模式」后，使用本机配置的服务商，仍可能收费。结果仅供预览，重新进入工坊恢复正式通道。正式结果和测试结果分别显示。
- 任务来源、目标和回执保存在任务画布。通过 `studio-libtv/recheck` 回读任务时不创建新任务。跨账号取回会被拒绝。后续打开工坊时，旧记录按任务画布的服务商识别通道。
- 客户进度由 `shared/studio-delivery.ts` 结合当前草稿、画布和任务计算。旧成片仅在当前镜头仍可交付、片段清单及公司与画幅匹配、文件仍存在时提供下载。

## 复现自动检查

在仓库根目录执行，使用 Node 22.19 或更高版本、本机 Chrome、FFmpeg 和 ffprobe。先构建 Web 界面，确保 Chrome 路径有效，避免浏览器用例被跳过。

```sh
npm run typecheck
npm run lint:ui
npm run build
qa_dir="$(mktemp -d)"
mkdir -p "$qa_dir/home"
HOME="$qa_dir/home" OPENTV_TELEMETRY=0 OPENTV_TEST_MODE=1 \
  CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  OPENTV_TEST_ARTIFACTS="$qa_dir" \
  node --experimental-strip-types --test --test-concurrency=3 --test-reporter=tap --test-force-exit \
  tests/unit.test.ts tests/mcp-agent.test.ts tests/master*.test.ts tests/studio*.test.* \
  tests/custom-studio-helpers.test.ts tests/gala-role.test.ts tests/run-review-four-shots.test.ts
```

2026-12-21 复测通过 117 项，失败和跳过均为 0。浏览器测试拦截生成请求，甲公司模拟改稿并验收一镜，乙公司复用一镜。两份 MP4 由本地合成服务实际输出并用 ffprobe 校验，测试临时项目在结束后清理。截图留在 `$qa_dir/delivery.png`。

单独追加 `tests/router-spa.test.ts` 和 `tests/tracert-tracking.test.ts` 做全站回归时仍有 17 项失败。12 项涉及遥测和旧定价事件，当前配置关闭遥测。5 项涉及封面、公告、画布提示、定价页品牌和帮助入口。未为这些断言重新开启遥测或恢复旧品牌。

本轮只读检查了 LibTV 连接和模型能力。真实素材上传、扣费生成、人工审片和安装版更新留给第 5 卡。
