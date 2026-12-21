# OpenDesign TV 桌面端正式发版

以下用 `0.1.1` 举例。换版本时，把示例中的 `0.1.1` 改成目标版本。命令从仓库根目录执行，使用已登录且有仓库权限的 GitHub CLI。安装包由 GitHub Actions 构建、整理和上传。

需要按 PR 打包、交接 Plane 或下载每日测试包，请看[桌面端预览包](desktop-previews.md)。

## 只下载单平台测试包

在可信分支上运行以下命令。将 `test_platform` 设为 `windows`（默认）、`mac-arm64` 或 `linux`，只构建所选平台。同一个非 main 分支再次触发会取消旧候选构建，包括其他平台。main 的每次构建独立运行。

```sh
gh workflow run desktop-candidate.yml -R github.com/nexu-io/opendesign-tv --ref "$(git branch --show-current)" \
  -f profile=test -f test_platform=windows -f api_env=test
```

在 Actions 运行页下载以 `test-` 开头的产物。Windows 测试包不签名、无需审批。Mac 测试包要求 `sign=true`，使用 Developer ID 签名，跳过公证。测试档忽略 `include_mac_x64`、`include_linux` 和 `notarize`。首次启动可能出现系统拦截提示，请参阅运行摘要。

`profile` 控制打包流程，`api_env` 独立控制应用连接的环境，默认仍为 `prod`。单平台测试包不能用于发布。以下步骤使用默认的 `profile=release`。

## 1. 通过普通 PR 改桌面端版本

从最新的 `main` 新建分支，执行以下命令。

```sh
(cd desktop && npm version 0.1.1 --no-git-tag-version)
git diff -- desktop/package.json desktop/package-lock.json
```

确认 `desktop/package.json` 的 `version`、`desktop/package-lock.json` 的顶层 `version` 和 `packages[""].version` 一致。把两个文件提交到同一个 PR。合入 `main` 后再打包，记下要发布的提交 SHA。此时不要创建 tag。

## 2. 在 main 上打候选包

```sh
gh workflow run desktop-candidate.yml -R github.com/nexu-io/opendesign-tv --ref main -f include_mac_x64=true
```

[Desktop candidates](https://github.com/nexu-io/opendesign-tv/actions/workflows/desktop-candidate.yml) 默认启用 macOS 签名和公证，默认 `api_env=prod`。正式版必须显式启用 Intel Mac 构建。`update_channel=auto` 默认按初始 API 环境选择更新源，prod 对应 stable，test 对应 test。允许 prod 显式选 test，拒绝 test 选 stable。测试环境包用 `-f api_env=test`，仅供测试，**不要用于正式发版**。

桌面包默认提供 Pricing。[签名运行时配置](runtime-config.md) 可临时关闭入口。通道根公钥必须在构建前固定，缺省时不发起配置请求。正式发版前请核对运行标题中的 `release · prod`。各平台的冒烟测试在入口启用时从侧边栏打开 `/pricing` 并返回首页，停用时检查入口已隐藏，全程不会下单或支付。macOS 和 Windows 的截图中可查看 `*-pricing.png`。

用下面的命令找到刚触发的构建。核对 `headSha` 和运行链接，等 `conclusion` 为 `success`，复制该行的 `databaseId` 作为候选构建的 run ID。

```sh
gh run list -R github.com/nexu-io/opendesign-tv --workflow desktop-candidate.yml --branch main \
  --limit 5 --json databaseId,headSha,conclusion,url
```

## 3. 从候选包发布或创建草稿

### 准备飞书更新摘要

发布前，在 GitHub Release 草稿正文或 `notes_path` 指向的发布说明中加入下面的区块。用 3–6 条中文短句告诉使用者这次能做什么、修复了什么。每条写在一行，最多 60 个字符，不写 PR 号、提交号、运行号或内部问题编号。保留中间单独的 `<!--` 和 `-->`，这样 GitHub 页面也会隐藏列表内容。

```markdown
<!-- feishu-summary -->
<!--
- 创作时可以在后台下载更新，退出应用时自动安装。
- 画布支持一次生成 1、2 或 4 张图片或视频。
- 修复了多个节点同时完成时部分结果丢失的问题。
-->
<!-- /feishu-summary -->
```

摘要区块缺失、没有列表项或清理后为空时，卡片提取「新功能与改进」「问题修复」中每个列表项开头的加粗文字。没有中文条目时，取 “What's new” 和 “Fixes” 中的加粗开头。纯修复版本也请填写摘要，或给每条修复加上简短的加粗开头（如 `- **修复了导出时的画幅错误。** 详情……`）。普通列表项不会自动提取。

含工程链接的摘要条目会被整条跳过，其他 Markdown 链接只保留文字。超出条数或长度时，卡片会截短摘要并附上「查看完整说明」。没有可用条目时，直接链接到发布说明。

仓库 Actions 变量 `FEISHU_DESKTOP_NOTIFY_ENABLED` 设为 `true` 且已配置 Secret `FEISHU_DESKTOP_NOTIFY_WEBHOOK` 时，发布通知才会发送。机器人启用签名校验时还需 Secret `FEISHU_DESKTOP_NOTIFY_SECRET`。回滚时自动通知，其他手动同步需另选 `notify=true`。

要预览卡片，请按第 4 节用已发布的 tag 预演 `release-sync.yml`。在运行摘要或 `desktop-release-preview` 产物的 `card.json` 中核对卡片。预演不会发送通知，下载按钮指向 GitHub，实际同步成功后指向 R2。下方 `desktop-release.yml` 的发布预演不会生成卡片。

### 在 CI 内发布并同步

将 `RUN_ID` 设为成功的 main 候选运行 ID，从 main 触发。以下命令先预演，核对摘要中的提交和文件并获得发布批准后才将 `dry_run` 改为 `false`。预演不会创建 Release，也不会调用同步工作流。

```sh
gh workflow run desktop-release.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f candidate_run_id="$RUN_ID" -f tag=v0.1.1 -f publish_and_sync=true -f dry_run=true
```

正式草稿和自动发布均要求 main 候选的两种 Mac 完成公证、Windows 通过签名校验。创建时会同时检查带 v 和不带 v 的标签及草稿，不能用另一种写法重复发布同一版本。CI 下载候选产物、校验并合并更新清单，上传全部附件后发布，再直接调用同一次运行中的 `sync` 作业。无需本地搬运安装包或手动发布。飞书通知仍受仓库开关和 Webhook 配置控制。

安装包或其他资产有任何字节变化都必须递增版本号，禁止移动已发布的 tag。补写只能恢复原始字节。

### 保留草稿供人工核对

运行下面的命令，按提示粘贴上一步的 run ID。若有已合入 `main` 的发布说明，在命令末尾追加 `-f notes_path=仓库内相对路径`。只想预演时改用 `-f dry_run=true`，不会创建草稿。

```sh
printf 'Desktop candidates run ID: '
read -r RUN_ID
gh workflow run desktop-release.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f candidate_run_id="$RUN_ID" -f tag=v0.1.1 -f prerelease=false -f dry_run=false
```

等[创建草稿的工作流](https://github.com/nexu-io/opendesign-tv/actions/workflows/desktop-release.yml)成功，在 [Releases](https://github.com/nexu-io/opendesign-tv/releases) 打开草稿。核对 tag、候选构建的目标提交和发布说明。默认不构建 Linux 时，应有以下 11 个资产。

```text
OpenDesign-TV-0.1.1-mac-arm64.dmg
OpenDesign-TV-0.1.1-mac-arm64.zip
OpenDesign-TV-0.1.1-mac-arm64.zip.blockmap
OpenDesign-TV-0.1.1-mac-x64.dmg
OpenDesign-TV-0.1.1-mac-x64.zip
OpenDesign-TV-0.1.1-mac-x64.zip.blockmap
OpenDesign-TV-0.1.1-win-x64-setup.exe
OpenDesign-TV-0.1.1-win-x64-setup.exe.blockmap
latest-mac.yml
latest.yml
SHA256SUMS.txt
```

GitHub Release 持续保留全套文件，供同步工作流下载和校验。**已安装原版 0.1.0 的用户仍从 GitHub 检查更新。0.1.1 发布时曾清理更新文件，原版 0.1.0 无法自动升级到该版本，请从 [Releases](https://github.com/nexu-io/opendesign-tv/releases/latest) 手动下载安装新版。** 从 0.1.1 起，客户端只从 R2 检查更新。

## 4. 确认发布和 R2 同步

使用 CI 自动发布时直接查看同一次运行的 `sync` 作业。若选择保留草稿，在草稿中取消勾选「Set as the latest release」，确认未勾选预发布，再点「Publish release」。发布会自动触发 [Sync desktop release](https://github.com/nexu-io/opendesign-tv/actions/workflows/release-sync.yml)。

确认对应 tag 的运行成功，并在摘要中核对 R2 已更新。正式版文件位于 `stable/0.1.1/`。同步还会更新 `stable/latest.json`、两个更新源 `stable/latest-mac.yml` 和 `stable/latest.yml`，以及 `stable/latest/` 下的三个固定下载地址。

正式版和测试版分别在 R2 的 `opentv/desktop/stable/<版本号>/` 和 `opentv/desktop/test/<版本号>/` 保留全套文件，包括更新清单、Mac ZIP、所有 blockmap 和 `SHA256SUMS.txt`。工作流逐个核对版本文件的公网响应和大小，完成本次 R2 写入后，将安装包的 SHA-256 写入 GitHub Release 正文末尾（已有校验段落会更新）。核对 GitHub 上的安装包、更新清单、ZIP、blockmap 和校验清单都在。

自动同步缺少 R2 配置或未确认写入成功时会报错，不清理附件、不发通知。此时 GitHub Release 已发布，修复配置后单独重试同步。手动补写缺配置时仍可跳过 R2。同步不再提供删除附件的开关。

### 预演、重跑与补写

先用以下命令预演，在运行摘要核对从 R2 补取的文件和两份更新清单。预演不会写入 R2、修改 Release 或发送通知。确认后将 `dry_run` 改为 `false` 重跑。

```sh
gh workflow run release-sync.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f tag=v0.1.1 -f dry_run=true -f notify=false
```

历史版本曾清理附件，仍可重跑。工作流从 GitHub 读取仍在的附件，从 R2 对应版本目录补取缺少的校验清单和更新文件，并按 `SHA256SUMS.txt` 校验全套文件。若版本目录缺少所需文件或校验失败，先查明原因并从原候选构建恢复缺失文件。补写历史版本不会把较新的渠道指针退回。

## 5. 从公网验证更新源和下载地址

在同一个终端中依次执行。两份清单都应返回 HTTP 200 和 `Cache-Control: no-cache`。核对 `version` 为 `0.1.1`，每个 `url` 和顶层 `path` 都以 `0.1.1/` 开头。Mac 清单应先列 x64 ZIP，再列 arm64 ZIP。

```sh
base=https://releases.open-design.ai/opentv/desktop/stable
version=0.1.1
for feed in latest-mac.yml latest.yml; do
  curl --suppress-connect-headers -fsSi "$base/$feed" | grep -Ei '^(HTTP/|cache-control:|version:|path:| *- url:)'
done
```

三个固定地址都应返回 HTTP 200。核对 `Content-Disposition` 中的文件名包含目标版本，例如 `OpenDesign-TV-0.1.1-mac-arm64.dmg`。

```sh
for suffix in mac-arm64.dmg mac-x64.dmg win-x64-setup.exe; do
  curl --suppress-connect-headers -fsSI "$base/latest/OpenDesign-TV-$suffix" | grep -Ei '^(HTTP/|content-disposition:)'
done
```

分别请求两个 ZIP 的第一个字节。应返回 HTTP 206 和 `Content-Range: bytes 0-0/文件总字节数`。如果返回 200，说明服务器没有按范围响应。

```sh
for arch in arm64 x64; do
  curl --suppress-connect-headers -fsS --range 0-0 --max-filesize 1024 -D - -o /dev/null \
    "$base/$version/OpenDesign-TV-$version-mac-$arch.zip" | grep -Ei '^(HTTP/|content-range:)'
done
```

## 6. 在 Mac 上验证自动升级

将已签名、版本号低于目标版本且使用 R2 的正式包放到「应用程序」目录。按 ⌘Q 完全退出后，联网重新打开。原版 0.1.0 需先手动升级，无法用于这项验证。

客户端从 R2 后台下载。打开项目并编辑画布，记下改动。看到更新就绪的静音通知后忽略它，按 ⌘Q 完全退出（仅关闭窗口不会退出）。等安装完成后重新打开，在「关于」中核对版本，再回到原画布确认改动已保存。

未授权通知时，后台更新就绪后，打开应用菜单，确认「重启以安装」和目标版本只出现一次。也可用「检查更新」确认已就绪，选择「稍后」再退出。若没有发现更新，核对当前版本、正式包标识、对应更新源和 ZIP 是否可访问。

## 7. 签名测试渠道和更新兼容性

在 main 上用 `profile=release`、`include_mac_x64=true`、`update_channel=test` 构建两次递增版本，例如 `0.1.3-test.1` 和 `0.1.3-test.2`。按第 3 节设置 `prerelease=true`。保留 macOS 签名公证和 Windows 发布者验证。测试渠道使用独立的 Electron 用户目录、更新缓存和更新源。应用安装位置和项目目录仍可能共用，请在专用设备或虚拟机上验证。API 环境单独用 `api_env` 指定。切换 API 环境不会切换更新源。单平台测试档和未签名 Windows、macOS 包关闭自动更新。

迁移域名、目录、签名或文件格式时，旧源至少双写两个正式版本，仍有用户依赖时继续保留。发布组装和同步均检查 0.1.1 的清单契约。更改契约前用上一正式版的签名包验证两种 Mac 架构和 Windows NSIS。记录升级前后版本、安装包大小、实际传输字节和项目重新打开结果。首次改用 store-asar 可能增加下载量，连续验证两个采用新格式的版本。

## 8. 分批推送、最低版本与回滚

1. 灰度首发用第 3 节的自动发布流程，设置 `publish_and_sync=true` 和 `staging_percentage=10`。也可以从首发就指定 `mac_percentage=10`、`windows_percentage=0`。手动发布草稿会触发全量同步。灰度期间只更新两个根清单和 `rollout.json`。GitHub Latest、`latest.json` 和固定下载地址保留上一正式版。每个系统只有一份更新清单，设为 0% 时该系统的旧客户端也暂时无法自动升到上一正式版，请缩短灰度窗口。
2. 在 `release-sync.yml` 使用 `feeds_only=true`、`tag=v0.1.3`。先按默认 `dry_run=true` 预览，再经批准执行。可以分别传 `mac_percentage=50`、`windows_percentage=0`，或用统一的 `staging_percentage=50`。观察下载失败、安装确认和崩溃情况，再将两个平台都调到 100 并传 `notify=true`。全量才切换下载入口，正式渠道会移动并回读 GitHub Latest。重复第 5 节公网核验。
3. 仅全量时可以传 `min_version=0.1.3`，不得高于目标版本。以当前全量 tag 再跑一次即可单独调整，留空继承，`clear` 清除。低于门槛且支持此策略的客户端提供手动下载和重试。安排长时间生成任务并编辑画布，确认生成和 Agent 轮次运行时仍能查看或取消任务，空闲后提示保存并重启。模拟服务失联，确认可以退出，Esc 不会触发下载。在点击重启前断网或撤回更新，确认窗口仍可用、服务仍运行，恢复后可以重试。早期客户端无法追溯支持新策略。
4. 回滚时不传 tag 或百分比。传 `from_version=0.1.3`（必须精确匹配当前 latest.json）和 `rollback_to=0.1.2`。撤回尚未全量的灰度时两者都填当前全量版本。回滚会验证历史文件、撤销问题版本、恢复根清单和下载入口，并在已配置通知时发送红色卡片。测试渠道加 `pointer_channel=test`，不会移动 GitHub Latest。已升级用户需要更高版本的修复包。
5. R2 与 GitHub 无跨服务事务。若中途失败，核对当前 latest.json，按实际值重新填写 from_version 并重试，检查两份清单、GitHub Latest 和固定下载地址。每季度及发版前在测试渠道演练下载后撤回、过期通知点击和退出安装，再用新版本向前恢复。在发版记录中附工作流链接、版本和平台验证结果。

### 灰度观察和回滚红线

这是人工验收门槛。发布前确认首次同步的清单确实带有预期比例。当前正式发布流程未传比例时会全量同步，事后调低比例不能保证已下载的包全部失效，撤回需执行回滚。需要灰度时，先确认获批的发布路径支持首档限量，再开始推送。比例仅约束自动更新，官网直装另计。

按 [Tracert 事件口径](TRACKING.md#47-桌面启动与会话健康) 筛选生产环境、`surface=desktop`，按 `release_channel × platform × arch` 分组，同组对比上一稳定版相同观察时长。正式放量只看 `stable`。下载和安装按 `target_version` 归属，启动和会话按 `current_version` 归属，排除 `unknown` 并单列缺失量。设备数按匿名 `identity.device_id` 去重。每档记录时间、版本、比例、分母、失败设备数和结论。

| 指标 | 分子与分母 | 暂停扩量并评估回滚的红线 |
| --- | --- | --- |
| 启动成功率 | `desktop_launch_finished` 成功数 / 全部终态，另看成功样本 `duration_ms` P95 和失败阶段 | 失败率 > 1% |
| 无崩溃会话率 | 1 − `crashed` 会话数 / 全部 `desktop_session_ended` 会话数。另算 1 − 崩溃设备数 / 有会话终态的设备数 | 无崩溃会话率 < 99.0% 或较上版下降 ≥ 0.5 个百分点 |
| 下载成功率 | `desktop_update_download_finished` 成功数 / 全部下载终态，按差分和全量拆看 | 失败率 > 5% |
| 安装确认成功率 | `desktop_update_install_finished` 成功数 / 全部确认终态，失败含 `not_applied`，按 `install_mode` 拆看 | 失败率 > 3% |

1. 建议按 **10% → 25% → 50% → 100%** 推进。每档至少观察 24 小时，每个适用分组每项至少 100 个终态且覆盖 20 台设备，全部低于风险阈值、无新增 P0/P1 崩溃指纹后才推进。全量后再观察 24 小时。只提供手动下载的平台不计算自动更新指标。
2. **任一组触线且该项受影响设备 ≥ 5 台**，立即停止扩量，核对上一可信版本，按上节预演并在获批后用 `rollback_to` 恢复指针，复核第 5 步。P0 数据丢失、安全或鉴权事故不受样本限制。已升级设备需更高版本修复。
3. 样本不足、触线但不足 5 台、异常退出激增、采集断流或发现新 P1 时维持当前档，补真机复现并交发布负责人决定。按目标版本并列查看 `install_started`、确认终态数和差额。尚未重启、撤回授权、旧客户端漏报均可能造成差额，不能把差额视为成功或直接记为失败。会话同样依赖再次启动，`abnormal` 需单列。崩溃上报接通前不可把缺失转储当作稳定性达标。
4. 首个含此修复的版本无法补齐旧版发起下载时缺失的数据，尤其是安装失败后仍运行旧代码的设备。首次灰度需并行核对签名包升级样本和用户反馈，待来源版本也包含修复后再用完整漏斗作比较。
