<div align="center">

<a href="docs/demos/00-fast-hype-promo.mp4">
  <img src="docs/screenshots/sig-dream-banner.png" alt="sig-dream | 8 Agents · 8 Video · 7 Image · 10 Text · 2 Audio · 3 Studios · 34 Skills" width="100%" />
</a>

**本地优先的开源 AI 无限画布与视频工作室**

把角色图、场景和分镜连在一张画布上。选好一张图，接着拍下一个镜头。

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Latest Release](https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&color=111111&labelColor=e4e4e7&label=Release)](https://github.com/ChenShuo2004/sig-dream/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&color=18181b&labelColor=f4f4f5)](https://github.com/ChenShuo2004/sig-dream/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square&labelColor=f4f4f5&color=18181b)](LICENSE)
[![关注作者 X](https://img.shields.io/badge/%E5%85%B3%E6%B3%A8%E4%BD%9C%E8%80%85-%40ChenshuoAI-111111?style=flat-square&logo=x&logoColor=white)](https://x.com/ChenshuoAI)

**[下载桌面版](https://github.com/ChenShuo2004/sig-dream/releases/latest)**　·　[观看宣传片](docs/demos/00-fast-hype-promo.mp4)　·　[使用手册](docs/user-manual.md)　·　[产品官网](https://aiyouwendu.com/zh/products/sig-dream/) · [视频演示](#视频演示) · [工作区全景](#工作区全景)

[创作案例](#创作案例) · [快速开始](#快速开始) · [第一个镜头](#第一个镜头) · [Agent 接入](#agent-接入) · [模型与渠道](#支持的模型与渠道) · [开发](#本地开发测试与打包) · [企业版](#企业版不开源) · [常见问题](#常见问题)

</div>

## 视频演示

点击动图打开完整视频。

| 宣传片 · 32 秒 | 完整产品介绍 · 68 秒 |
| --- | --- |
| [![宣传片 · 32 秒](docs/screenshots/fast-hype-promo.gif)](docs/demos/00-fast-hype-promo.mp4) | [![完整产品介绍 · 68 秒](docs/tour/overview.gif)](docs/demos/00-full-overview-promo.mp4) |

| 模型配置 | 无限画布 | 复刻与替换 |
| --- | --- | --- |
| [![模型配置](docs/demos/01-overview-and-config.gif)](docs/demos/01-overview-and-config.mp4) | [![无限画布](docs/demos/02-infinite-canvas.gif)](docs/demos/02-infinite-canvas.mp4) | [![复刻与替换](docs/demos/04-replication-and-replacement.gif)](docs/demos/04-replication-and-replacement.mp4) |

<details>
<summary><b>查看全部 72 项及图标（模型按系列统计，实际可用性取决于渠道）</b></summary>

[![sig-dream catalog](docs/screenshots/sig-dream-catalog.png)](docs/screenshots/sig-dream-catalog.png)

</details>

## 创作案例

| [从剧本开始](docs/user-manual.md#script) | [从参考片开始](docs/user-manual.md#replication) | [从已有成片开始](docs/user-manual.md#replacement) |
| --- | --- | --- |
| [![剧本工作室](docs/demos/03-script-studio.gif)](docs/demos/03-script-studio.mp4) | [![复刻工作室](docs/demos/04-replication-studio.gif)](docs/demos/04-replication-studio.mp4) | [![替换工作室](docs/demos/06-replacement-studio.gif)](docs/demos/06-replacement-studio.mp4) |
| **剧本工作室** · 先做角色和场景设定，再把剧本拆成 16 段分镜。 | **复刻工作室** · 拆解追逐戏的动作和运镜，换用自己的角色逐段生成。 | **替换工作室** · 对照原片和新版口播，查看人物、配音与口型的变化。 |

## 工作区全景

点击全景图查看高清原图。

[![首页、提示词库与技能中心](docs/tour/workspace.jpg)](docs/tour/workspace.jpg)

[![画布全局、节点与参考图编辑](docs/tour/canvas.jpg)](docs/tour/canvas.jpg)

[![剧本、复刻与替换工作室](docs/tour/studios.jpg)](docs/tour/studios.jpg)

## 快速开始

**第一次使用，推荐[下载桌面版](https://github.com/ChenShuo2004/sig-dream/releases/latest)。** 无需单独安装 Node.js 或数据库。导入素材、整理画布无需 API Key，生成图片或视频时再[配置模型渠道](docs/user-manual.md#configuration)。

| 平台 | 推荐下载文件 | 说明 |
| --- | --- | --- |
| **macOS（Apple Silicon）** | `sig-dream-*-mac-arm64.dmg` | 拖入「应用程序」打开即用；内置本地服务、CORS 代理与窗口状态记忆 |
| **macOS（Intel 芯片）** | `sig-dream-*-mac-x64.dmg` | 同上 |
| **Windows（x64）** | `sig-dream-*-win-x64-setup.exe` / `.zip` | 标准安装向导版（支持自定义目录）或解压即用绿色包 |
| **Linux（x64）** | `sig-dream-*-linux-x64.AppImage` / `.deb` | 赋予可执行权限直接运行，或使用 `apt` 安装 |

安装包和校验文件以当次发布为准。遇到系统安全提示时，先核对下载来源与校验值，再查看[安装说明](docs/user-manual.md#installation)。

<details>
<summary><b>Web 便携包 · Node.js 20+</b></summary>

在 [**Releases**](https://github.com/ChenShuo2004/sig-dream/releases/latest) 下载 `sig-dream-*-web-portable.zip`，解压后直接双击启动：

- **macOS**：双击 `启动-macOS.command`
- **Windows**：双击 `启动-Windows.bat`
- **Linux / 终端**：运行 `./start.sh`

本地服务将自动启动并在默认浏览器打开（默认 `http://localhost:3000`，端口占用时自动顺延）。

</details>

<details>
<summary><b>Docker Compose 部署</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm run access:init
docker compose up -d
```

启动后访问 [http://localhost:3000](http://localhost:3000)（容器内置 `/healthz` 健康检查），使用 `.env` 中生成的密码登录。默认只绑定本机。公网部署前必须配置 TLS 反向代理并设置 `SIG_DREAM_SECURE_COOKIE=1`；勿提交 `.env`。

</details>

<details>
<summary><b>从源码运行 · 推荐 Node.js 22+</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

</details>

## 第一个镜头

用一张角色图试拍一段书店场景。每一步都可以保留多个版本，选好后再连接下一个节点。

1. **导入角色。** 新建无限画布，拖入一张角色图，连接到支持参考图的图片生成节点。
2. **确定画面。** 输入「保留角色的发型和衣着。傍晚的书店里，角色侧身站在书架前，窗光落在书脊上。」生成后检查人物和构图。
3. **让画面动起来。** 把选中的图片接到视频生成节点，选择支持图片参考的模型。输入「镜头缓慢推近，角色抽出一本书，低头翻开。保持单一连续镜头。」
4. **保存成果。** 下载满意的视频，再[导出项目 ZIP](docs/user-manual.md#backup)，保留可继续编辑的画布。

> 工程默认保存在本机。调用远程模型时，提示词和所需素材会发送给所选服务商，可能产生费用。只想熟悉界面时，可以先用本地图片和文本节点练习连线。

## Agent 接入

保持 sig-dream 运行，打开 **Agent → 连接**，选择客户端并复制 MCP 配置。刷新客户端后，确认能看到 `infinite-canvas` 工具，再用这条指令检查连接。

> 只读取当前画布，告诉我项目 ID、节点总数和各类型节点数量。不要修改画布，也不要提交生成任务。

面板提供 Codex、Claude、Cursor、Grok Build、OpenCode、Antigravity、Muse Code 和 Pi 的配置。客户端版本和连接方式会影响可用功能，详见 [本机 stdio 与远程 HTTP 接入指南](docs/agent-connections.md)。

## 赞助商

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="模真真 AI 比价与验真平台">
      </a>
    </td>
    <td valign="middle">
      <b>买 AI 别花冤枉钱｜模真真</b><br>
      免费的 AI 比价与验真平台：<b>2000+ 模型 · 35 万+ 渠道</b>，对比官方订阅、按量 API 与套餐价格；汇集 <b>5000+ 中转站 · 10 万份报告</b>，查模型真假与用户口碑。提供 <b>1200+ 号商 · 2 万+ 商品</b>的买号/充值导航，每天更新免费额度和羊毛活动。模真真自己不卖任何 AI 服务，排名只看数据。<br><br>
      👉 通过 <a href="https://mozhenzhen.com/go/sig-dream">sig-dream 专属链接访问模真真</a>，买 AI 前先查价格、真假和口碑。
    </td>
  </tr>
</table>


## 核心工作区

[首页总览](docs/screenshots/home-overview-light.jpg) · [技能中心截图](docs/screenshots/skills-center-dark.jpg) · [与 ComfyUI、InvokeAI 的对比指南](https://aiyouwendu.com/zh/guides/sig-dream-vs-comfyui-vs-invokeai/)

<a href="docs/demos/02-infinite-canvas.mp4">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/canvas-edit.png" />
    <img src="docs/screenshots/canvas-edit-light.jpg" alt="无限画布中连接角色参考图与生成节点，编辑提示词并对比结果" width="100%" />
  </picture>
</a>

| 工作区 | 路由 | 适用场景与核心能力 |
| --- | --- | --- |
| **无限画布** | `/canvas` | 图片、视频、音频、文本节点自由连线；支持打组、多图参考改图、局部遮罩标注、整组引用生成与 Canvas Agent 协同编排。 |
| **剧本工作室** | `/studio/script` | 粘贴或上传最高 10 万字剧本，选择统一视觉风格预设，自动拆分角色、场景、道具设定与逐集分镜脚本。 |
| **复刻工作室** | `/studio/replication` | 导入参考视频自动拆解镜头与提示词脚本，逐段复刻生成，支持按修改意见对单段重新生成。 |
| **替换工作室** | `/studio/replacement` | 支持「视频人物与声音替换」与「仅声音克隆」双模式，跨多模型渠道完成主体替换与成片合成。 |
| **生图 / 视频工作台** | `/image` · `/video` | 独立三栏快速生图与首尾帧 / 多参考视频创作台，刷新页面自动续查远端任务，支持视频首帧/尾帧/当前帧截取。 |
| **内置技能中心** | `/skills` | 涵盖分镜、动效与 3D 创作，支持分类检索、一键复制指令并同步 `.agents/skills/` 供 MCP Agent 调用。 |
| **本地资产库** | `/assets` | 在本机浏览器集中管理常用角色图、场景图、视频与角色设定，支持打包导出与跨画布复用。 |

---

## 支持的模型与渠道

点击右上角 **⚙️ 模型渠道与设置**（或首页「配置模型渠道」），填入渠道地址（Base URL）与 API Key 即可自由组合文本、生图、视频与音频模型：

- **通用标准协议**：任意 OpenAI 兼容接口、Google Gemini、DeepSeek 官方、OpenRouter 等
- **视频与工作流生态**：火山引擎方舟（Seedance 2.0 系列）、RunningHub（ComfyUI 工作流与视频编辑）、MiniMax H3 及主流聚合中转渠道（OpenLux / AI007 / OnionCreate / Geeknow / APIMart 等）
- **零依赖本地 CORS 代理**：开发模式、生产服务、Web 便携包与桌面客户端均内置 [`server/proxy.mjs`](server/proxy.mjs)，自动转发存在浏览器跨域限制的上游接口，Key 仅随请求头透传、绝不落盘

---

## 本地开发、测试与打包

```bash
# 1. 类型检查与单元测试
npm run typecheck
npm test

# 2. 启动本地无 API Key 全流程端到端冒烟测试（需本机具备 Chromium / Chrome）
npm run test:smoke

# 3. 生产构建与本地预览托管
npm run build
npm run start:open

# 4. 构建免 npm install 的跨平台 Web 便携包（输出至 release/）
npm run build:portable

# 5. 启动或打包 Electron 桌面客户端（首次需先 cd desktop && npm install）
npm run desktop:dev     # 本地启动桌面客户端
npm run desktop:mac     # 打包 macOS dmg / zip (arm64 + x64)
npm run desktop:win     # 打包 Windows NSIS 安装包与便携 zip
npm run desktop:linux   # 打包 Linux AppImage / deb

# 6. 发版前一键同步根包、桌面包与 VERSION 版本号
npm run version:sync -- 0.3.4
```

推送与版本号一致的 `v*` Git 标签（如 `git tag v0.3.4 && git push origin main --tags`）即可触发 [`.github/workflows/release.yml`](.github/workflows/release.yml)，自动完成类型检查、单测、Web 便携包与三端桌面安装包构建、SHA-256 校验生成并发布至 GitHub Releases。

---

## 企业版（不开源）

> [!IMPORTANT]
> **企业版为闭源商业版本，源码不开源。** 本仓库公开的为面向个人与单机创作的社区开源版（MIT License）；下方展示的团队局域网素材库、NAS 直传与剪辑软件直拖、多角色权限审计与声音克隆/翻唱工作台属于企业版能力，源码不对外开放。

**从剧本到成片，全在一张画布。**<br/>
无限画布 × 局域网素材库 × 团队桌面直拖 · `FROM SCRIPT TO FINAL CUT. ALL ON ONE CANVAS.`

<img src="docs/screenshots/enterprise-promo.gif" alt="sig-dream 企业版宣传片预览：从剧本到成片，全在一张画布" width="1000">

### 社区开源版 vs. 企业版（不开源）

| 能力维度 | 社区开源版（本仓库 · MIT） | 企业版（闭源 · 不开源） |
| --- | --- | --- |
| 源码与授权 | MIT 开源，单机开箱即用 | 闭源商业授权，源码不开源 |
| 无限画布与工作室 | 无限画布、生图/改图/视频、34+ 内置创作与动效 Skill、剧本/复刻/替换工作室 | 包含社区版全部能力 + 团队画布共享与全流程分组生产编排 |
| 运行与桌面端 | Web 便携包、Docker、macOS / Windows / Linux 单机桌面版 | 团队桌面客户端：直连局域网 NAS 素材库，原片直接拖进剪映/PR/达芬奇 |
| 局域网素材库与文件机 | 本地 IndexedDB 存储 + JSON/WebDAV 备份 | PostgreSQL 元数据 + 局域网文件机（NAS 直传、自动缩略图与 H.264 预览，原片不出内网） |
| 团队权限与审计 | 无需登录（单人使用） | 双素材库域隔离、4 种角色 / 30 项精细权限点、全量操作审计日志 |
| 声音克隆与改词翻唱 | — | 集成局域网 GPU 推理（Seed-VC 零样本换音色 + SVS 改词翻唱与 A/B 对比） |
| 部署与支持 | GitHub Issues 社区交流 | 企业内网私有化部署、多机节点接入与专属技术支持 |

如需企业版完整高清演示、内网私有化部署或商业授权咨询，请联系作者 [@ChenshuoAI](https://x.com/ChenshuoAI)。

---

## 项目结构

```text
sig-dream/
├── src/                      # React 19 + TypeScript + Vite 7 前端（首页、无限画布、三大工作室、34+ 内置技能中心、资产库）
├── .agents/skills/           # 内置创作与动效 Skill（同步打包至桌面端、Web 便携包与 Docker 镜像）
├── public/                   # 静态资源与品牌图标
├── packages/canvas-agent/    # 本地 MCP / Canvas Agent 桥接与协同运行时
├── server/
│   ├── proxy.mjs             # 零依赖本地 CORS 转发代理
│   └── index.mjs             # 生产静态托管 + 端口自动顺延 + /healthz 健康检查
├── desktop/                  # macOS / Windows / Linux 社区版 Electron 桌面客户端（带窗口记忆与菜单栏增强）
├── promo-film/               # HyperFrames 开源宣传片可编辑工程与自动采图/配乐脚本
├── scripts/
│   ├── build-portable.mjs    # 打包免 npm install 的 Web 便携包
│   ├── sync-version.mjs      # 一键同步全仓版本号
│   ├── smoke-test.mjs        # Playwright 无 API Key 全模块端到端冒烟测试
│   └── render-demos.mjs      # Playwright + FFmpeg 模块化功能演示视频渲染脚本
├── tests/                    # Node 原生单元测试（node:test）
├── docs/
│   ├── user-manual.md        # 中文使用手册：安装、创作流程、备份迁移与故障排查
│   ├── agent-connections.md  # 多客户端 MCP / Agent 接入指南
│   ├── screenshots/          # 首屏宣传动图、角色分镜海报与界面实拍
│   └── demos/                # 1080p 开源宣传片与分模块功能演示视频
├── .github/workflows/
│   └── release.yml           # 自动检查、构建 Web 便携包 + 三端桌面安装包 + SHA256SUMS 并发布 Release
├── Dockerfile                # 多阶段生产容器镜像
├── docker-compose.yml        # 一键容器编排
└── package.json
```

---

## 常见问题

<details>
<summary><b>1. 我的 API Key 和画布数据存在哪里？安全吗？</b></summary>

画布工程、素材和渠道配置默认保存在本机。调用远程模型时，请求会发送到配置的服务商。启用 WebDAV 后，备份会写入指定服务器。请妥善保管密钥，分享工程前检查其中的素材和配置。

</details>

<details>
<summary><b>2. 桌面版重启后，我保存在里面的画布、窗口尺寸和 API Key 会丢吗？</b></summary>

正常重启通常会保留数据。浏览器存储按访问地址和端口隔离，端口变化可能导致旧工程暂时不可见。先检查原来的访问地址，再按[备份与迁移指南](docs/user-manual.md#backup)恢复工程。

</details>

<details>
<summary><b>3. 内置的 创作与动效 Skill 存在哪里？MCP Agent 怎么调用？</b></summary>

所有内置 Skill 均已同步落盘在仓库 `.agents/skills/<skill-name>/SKILL.md` 并内置于应用 `/skills` 技能中心。你既可以在页面里一键复制触发词或完整 `SKILL.md` 指令，也可以在 **Agent → 连接** 接入 Codex / Claude / Cursor / Antigravity 等 MCP 客户端后直接按 `$skill-name` 调用。

</details>

<details>
<summary><b>4. 之前下载过 v0.2.0 旧版本，需要升级吗？</b></summary>

强烈建议升级到 `v0.3.1+`。早期 `v0.2.0` 依赖旧版后端架构；从 `v0.3.0` 起社区开源版已重构为零数据库本地优先架构，真正做到下载即用。

</details>

---

## 致谢与许可证

- sig-dream 基于 [basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas)（MIT License）二次开发，在其无限画布、生图、视频与 Agent 能力之上，扩展了剧本 / 复刻 / 替换三大工作室、多渠道视频模型适配与开箱即用桌面/便携打包方案。原项目许可证保留于 [LICENSE.upstream-infinite-canvas](LICENSE.upstream-infinite-canvas)。
- 本项目采用 [MIT License](LICENSE) 开源 · 由 [有温度AI](https://aiyouwendu.com/zh/products/sig-dream/) 团队开源维护，欢迎 Star、Fork、Issue 与 PR。

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=ChenShuo2004/sig-dream&type=Date)](https://star-history.com/#ChenShuo2004/sig-dream&Date)

</div>
