<p align="center">
  <img src="docs/assets/readme/sig-dream-hero.jpg" width="100%" alt="sig-dream —— 本地优先的开源 AI 无限画布、3D 导演台、多轨剪辑与 22+ BYOA Agent 视频工作室">
</p>

<p align="center"><strong>🎬 本地优先的开源 AI 无限画布、3D 导演台、多轨剪辑与 22+ BYOA Agent 视频工作室</strong></p>

<p align="center">把角色图、场景和分镜连在一张画布上。选好一张图，接着拍下一个镜头。</p>

<p align="center">
  <a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><img src="https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&amp;color=111111&amp;labelColor=e4e4e7&amp;label=Release" alt="Latest Release"></a>
  <a href="https://github.com/ChenShuo2004/sig-dream/stargazers"><img src="https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&amp;color=18181b&amp;labelColor=f4f4f5" alt="GitHub Stars"></a>
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.19+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.zh-CN.svg" alt="Apache 2.0 许可证"></a>
  <a href="https://x.com/ChenshuoAI"><img src="https://img.shields.io/badge/%E5%85%B3%E6%B3%A8%E4%BD%9C%E8%80%85-%40ChenshuoAI-111111?style=flat-square&amp;logo=x&amp;logoColor=white" alt="关注作者 @ChenshuoAI"></a>
</p>

<p align="center"><a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><strong>下载桌面版</strong></a> · <a href="https://aiyouwendu.com/zh/products/sig-dream/">产品官网</a> · <a href="#workspace">工作台</a> · <a href="#quick-start">快速开始</a> · <a href="#first-shot">第一个镜头</a> · <a href="#agent-mcp">Agent 接入</a> · <a href="#sponsors">赞助商</a> · <a href="#enterprise">企业版</a></p>

<div align="center">

[English](README.md) · **简体中文** · [日本語](README.ja.md) · [한국어](README.ko.md)

</div>

# 🎬 认识 sig-dream

✨ **sig-dream** 是**本地优先的开源 AI 无限画布与全栈视频工作室** —— 将 **Master Studio（定制工作室）**、**3D 导演台**、**多轨视频剪辑**、**LibTV 生成**、**跨镜头场景替换与联动影响面板**以及 **22+ 本地 BYOA 编程 Agent** 整合在同一个工作台里。

- 🎨 **无限画布与节点编排。** 把角色图、场景图、剧本、视频和音频自由连线在一张画布上，每一步都可以保留多个版本，选好后再拍下一镜。
- 🎥 **Master Studio 与 3D 导演台。** 支持全流程定制片生产、3D 白模布景与机位焦段控制、跨镜头一键替换场景并自动评估联动影响，内置多轨时间线剪辑与 FFmpeg 导出。
- 🤖 **原生 BYOA（22+ 编程 Agent 与 41 个 MCP 工具）。** 直接用 **Codex**、**Claude Code**、**Antigravity**、**Cursor**、**OpenCode**、**DeepSeek** 或 **WorkBuddy** 驱动分镜拆解、画布节点、关键帧、视频生成、口型同步与成片合成。
- 💻 **本地优先，不限并发。** 透明本地目录 + 原生 macOS / Windows Electron 桌面端。支持 **100% 免登录 BYOK**（600+ 多模态模型），并支持 **LibTV** 与任意 OpenAI 兼容渠道。

<a id="workspace"></a>

## 🎛️ sig-dream 创作工作台

<details open>
<summary><strong>界面预览（7 张）</strong></summary>

<table width="100%">
<tr>
<td colspan="2">
<a href="docs/assets/readme/workspace.zh-CN.webp"><img src="docs/assets/readme/workspace.zh-CN.webp" width="100%" alt="sig-dream 无限画布：角色与场景参考图连接视频生成节点"></a><br>
<strong>无限画布</strong> —— 角色设定、场景参考与视频分镜全在一张画布上连线创作
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/director-3d.zh-CN.webp"><img src="docs/assets/readme/studio/director-3d.zh-CN.webp" width="100%" alt="3D 导演台：角色站位、机位切换、画幅与焦段控制"></a><br>
<strong>3D 导演台</strong> —— 出图前先锁定角色朝向、机位角度、画幅比例与镜头焦段
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/editor.zh-CN.webp"><img src="docs/assets/readme/studio/editor.zh-CN.webp" width="100%" alt="多轨视频剪辑时间线与预览"></a><br>
<strong>多轨视频剪辑</strong> —— 在内置时间线上排列、裁剪镜头并实时预览成片
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/home.zh-CN.webp"><img src="docs/assets/readme/studio/home.zh-CN.webp" width="100%" alt="首页：新建空白画布、导入本地文件或使用精选模板"></a><br>
<strong>工作台首页</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/adapt.zh-CN.webp"><img src="docs/assets/readme/studio/adapt.zh-CN.webp" width="100%" alt="短剧与参考视频改编工作台"></a><br>
<strong>参考视频 / 短剧改编</strong>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/media.zh-CN.webp"><img src="docs/assets/readme/studio/media.zh-CN.webp" width="100%" alt="项目本地素材库"></a><br>
<strong>项目素材库</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/export.zh-CN.webp"><img src="docs/assets/readme/studio/export.zh-CN.webp" width="100%" alt="成片导出与分享"></a><br>
<strong>导出与分享</strong>
</td>
</tr>
</table>

</details>

<a id="quick-start"></a>

## ⚡ 快速开始

### 1. 下载桌面版（推荐）

前往 [**GitHub Releases**](https://github.com/ChenShuo2004/sig-dream/releases/latest) 直接下载 **macOS（Apple Silicon / Intel）** 与 **Windows（x64）** 安装包 —— 内置本地引擎、原生目录选择器与本地 CLI Agent 自动发现，开箱即用。

### 2. 从源码运行

需要安装 **Node.js `>= 22.19.0`** 和 **FFmpeg / FFprobe**（macOS 可执行 `brew install ffmpeg`）。

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

如需从源码启动 Electron 桌面端：

```bash
npm run build
cd desktop && npm install && npm run dev
```

<a id="first-shot"></a>

## 🎞️ 第一个镜头

用一张角色图试拍一段书店场景。每一步都可以保留多个版本，选好后再连接下一个节点。

1. **导入角色。** 新建无限画布，拖入一张角色图，连接到支持参考图的图片生成节点。
2. **确定画面。** 输入「保留角色的发型和衣着。傍晚的书店里，角色侧身站在书架前，窗光落在书脊上。」生成后检查人物和构图。
3. **让画面动起来。** 把选中的图片接到视频生成节点，选择支持图片参考的模型。输入「镜头缓慢推近，角色抽出一本书，低头翻开。保持单一连续镜头。」
4. **保存成果。** 下载满意的视频，或直接备份本地工程目录，随时继续编辑。

> 工程默认保存在本机。调用远程模型时，提示词和所需素材仅会发送给你配置的服务商。只想熟悉界面时，可以先用本地图片和文本节点练习连线。

<a id="agent-mcp"></a>

## 🤖 Agent 接入（BYOA & MCP）

一行命令完成本机编程 Agent 配置、内置 Skill 安装与 MCP 握手验证（详见 [`install.md`](install.md)）：

```bash
npm run setup -- --host codex   # 也支持：claude | agy | cursor | opencode | workbuddy | deepseek
npm run mcp:check
```

接入完成后，可以用这条只读指令检查连接：

> 只读取当前画布，告诉我项目 ID、节点总数和各类型节点数量。不要修改画布，也不要提交生成任务。

<a id="sponsors"></a>

## ❤️ 赞助商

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

<a id="features"></a>

## 🧩 核心工作区

[产品官网](https://aiyouwendu.com/zh/products/sig-dream/) · [与 ComfyUI、InvokeAI 的对比指南](https://aiyouwendu.com/zh/guides/sig-dream-vs-comfyui-vs-invokeai/)

| 工作区 | 适用场景与核心能力 |
| --- | --- |
| **无限画布** | 图片、视频、音频、文本节点自由连线；支持打组、多图参考改图与 Agent 协同编排。 |
| **Master Studio（定制工作室）** | 面向定制片的端到端生产工作流，支持 **LibTV 生成**、**跨镜头场景替换**与**联动影响面板**，自动追踪受影响镜头。 |
| **3D 导演台** | 零显卡负担的 3D 空间白模布景，出图前锁定角色朝向、机位与焦段，保证多镜头空间一致性。 |
| **多轨视频剪辑** | 内置时间线剪辑、音画对齐、字幕合成与 FFmpeg 本地高质量导出。 |
| **短剧 / 参考片改编** | 导入参考视频、链接或大纲，自动拆解分镜结构并生成可编辑工作流。 |
| **本地资产库与技能中心** | 集中管理常用角色、场景与素材；内置分镜、导演、动效与 3D Skill 并同步至 `.agents/skills/`。 |

## 🔌 支持的模型与渠道（BYOK）

支持 **100% 免登录 BYOK**，自由组合 `600+` 多模态模型与渠道：

- **视频模型**：MiniMax H3、HappyWan、MAGI-2、Seedance 2.5 / 2.0、Kling 4.5 / 3.0、LibTV 生成等。
- **图像模型**：Nano Banana 3 / Pro、Seedream 5.0、GPT Image 2.6、FLUX 等。
- **文本与音频**：任意 OpenAI 兼容接口、Claude、Gemini、DeepSeek、Grok、TTS 配音与口型同步管线。

<a id="development"></a>

## 🛠️ 本地开发与验证

```bash
# 类型检查（服务端 + 前端）
npm run typecheck

# 运行单元测试与集成测试
npm test

# 生产构建
npm run build

# 启动本地开发服务（后端 + Vite 前端）
npm run dev
```

<a id="enterprise"></a>

## 🏢 企业版（不开源）

> [!IMPORTANT]
> **企业版为闭源商业版本，源码不开源。** 本仓库公开的为面向个人与单机创作的社区开源版（Apache-2.0 License）；团队局域网素材库、NAS 直传与剪辑软件直拖（剪映 / PR / 达芬奇）、多角色权限审计与局域网 GPU 声音克隆/翻唱工作台属于企业版能力，源码不对外开放。

| 能力维度 | 社区开源版（本仓库 · Apache-2.0） | 企业版（闭源 · 不开源） |
| --- | --- | --- |
| 源码与授权 | Apache-2.0 开源，单机开箱即用 | 闭源商业授权，源码不开源 |
| 画布与工作室 | 无限画布、Master Studio、3D 导演台、多轨剪辑、22+ BYOA Agent | 包含社区版全部能力 + 团队画布共享与全流程分组生产编排 |
| 桌面端与素材库 | 单机桌面版 + 本地目录资产库 | 团队桌面端直连局域网 NAS，原片直拖剪映 / PR / 达芬奇，原片不出内网 |
| 团队权限与审计 | 无需登录（单人使用） | 双素材库域隔离、多角色精细权限点、全量操作审计日志 |
| 声音克隆与翻唱 | — | 集成局域网 GPU 推理（零样本换音色 + 改词翻唱与 A/B 对比） |

如需企业版完整高清演示、内网私有化部署或商业授权咨询，请联系作者 [@ChenshuoAI](https://x.com/ChenshuoAI)。

## ❓ 常见问题

<details>
<summary><b>1. 我的 API Key 和画布数据存在哪里？安全吗？</b></summary>

画布工程、素材和渠道配置默认保存在本机目录中。调用远程模型时，请求直接发送到你配置的服务商。分享工程前请检查其中的素材与配置。

</details>

<details>
<summary><b>2. 内置的创作与动效 Skill 存在哪里？MCP Agent 怎么调用？</b></summary>

所有内置 Skill 均位于仓库 `.agents/skills/<skill-name>/SKILL.md`。运行 `npm run setup -- --host <客户端>` 后，Codex / Claude Code / Cursor / Antigravity 等客户端即可直接调用内置 Skill 与 41 个 MCP 工具。

</details>

## 🙏 致谢与许可证

- 本项目采用 [Apache-2.0 License](LICENSE) 开源。
- 由 [有温度AI](https://aiyouwendu.com/zh/products/sig-dream/) 维护，欢迎关注 [@ChenshuoAI](https://x.com/ChenshuoAI)，也欢迎 Star、Fork、Issue 与 PR。

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=ChenShuo2004/sig-dream&type=Date)](https://star-history.com/#ChenShuo2004/sig-dream&Date)

</div>
