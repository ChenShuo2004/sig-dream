<p align="center">
  <img src="docs/assets/readme/sig-dream-hero.jpg" width="100%" alt="sig-dream — Local-First AI Infinite Canvas, 3D Director, Multi-Track Video Editor & 22+ BYOA Agent Studio">
</p>

<p align="center"><strong>🎬 Local-First AI Infinite Canvas, 3D Director, Multi-Track Video Editor &amp; 22+ BYOA Agent Studio</strong></p>

<p align="center">Connect character sheets, scenes, and storyboards on one canvas. Pick a frame you love, then direct the next shot.</p>

<p align="center">
  <a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><img src="https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&amp;color=111111&amp;labelColor=e4e4e7&amp;label=Release" alt="Latest Release"></a>
  <a href="https://github.com/ChenShuo2004/sig-dream/stargazers"><img src="https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&amp;color=18181b&amp;labelColor=f4f4f5" alt="GitHub Stars"></a>
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.19+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.svg" alt="Apache 2.0 license"></a>
  <a href="https://x.com/ChenshuoAI"><img src="https://img.shields.io/badge/X-@ChenshuoAI-111111?style=flat-square&amp;logo=x&amp;logoColor=white" alt="Follow @ChenshuoAI on X"></a>
</p>

<p align="center"><a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><strong>Download Desktop</strong></a> · <a href="https://aiyouwendu.com/zh/products/sig-dream/">Website</a> · <a href="#workspace">Workspace</a> · <a href="#quick-start">Quick Start</a> · <a href="#first-shot">First Shot</a> · <a href="#agent-mcp">Agent &amp; MCP</a> · <a href="#sponsors">Sponsors</a> · <a href="#enterprise">Enterprise</a></p>

<div align="center">

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

</div>

# 🎬 Introducing sig-dream

✨ **sig-dream** is a **local-first, open-source AI infinite canvas & full-stack video studio** — uniting **Master Studio**, **3D Director**, **multi-track video editing**, **LibTV generation**, **cross-shot scene replacement & coordination impact analysis**, and **22+ local BYOA coding agents** in one workspace.

- 🎨 **Infinite Canvas & Node DAGs.** Connect reference images, characters, scenes, scripts, video clips, and audio tracks on a single zoomable canvas — keep multiple takes and branch freely.
- 🎥 **Master Studio & 3D Director.** Plan multi-shot productions, block camera angles in 3D, swap scenes across shots with automatic coordination impact checks, and edit on the built-in multi-track timeline.
- 🤖 **Native BYOA (22+ Coding Agents & 41 MCP Tools).** Drive script breakdown, canvas nodes, keyframes, video generation, lip-sync, and FFmpeg mastering directly from **Codex**, **Claude Code**, **Antigravity**, **Cursor**, **OpenCode**, **DeepSeek**, or **WorkBuddy**.
- 💻 **Local-First & Uncapped Concurrency.** Plain local project folders + native macOS / Windows Electron desktop app. Run **100% login-free with BYOK** (`600+` multimodal models), or pair with **LibTV** and custom OpenAI-compatible providers.

<a id="workspace"></a>

## 🎛️ Inside sig-dream

<details open>
<summary><strong>Workspace previews (7)</strong></summary>

<table width="100%">
<tr>
<td colspan="2">
<a href="docs/assets/readme/workspace.webp"><img src="docs/assets/readme/workspace.webp" width="100%" alt="sig-dream infinite canvas with character and scene references connected to video shots"></a><br>
<strong>Infinite Canvas</strong> — Connect character sheets, scene studies, and video shots in one visual workflow
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/director-3d.webp"><img src="docs/assets/readme/studio/director-3d.webp" width="100%" alt="3D Director Desk with actors, camera selection, aspect ratio and focal length controls"></a><br>
<strong>3D Director Desk</strong> — Block actors, camera angles, aspect ratio, and focal length before rendering
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/editor.webp"><img src="docs/assets/readme/studio/editor.webp" width="100%" alt="Multi-track video editor timeline and preview"></a><br>
<strong>Multi-Track Video Editor</strong> — Arrange, trim, and master shots on the built-in timeline
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/home.webp"><img src="docs/assets/readme/studio/home.webp" width="100%" alt="Start with a blank canvas, local files, or featured templates"></a><br>
<strong>Home</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/adapt.webp"><img src="docs/assets/readme/studio/adapt.webp" width="100%" alt="Adapt a video link, story, or local video into a multi-shot workflow"></a><br>
<strong>Drama Adaptation</strong>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/media.webp"><img src="docs/assets/readme/studio/media.webp" width="100%" alt="Project media library"></a><br>
<strong>Project Media</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/export.webp"><img src="docs/assets/readme/studio/export.webp" width="100%" alt="Export video with format, resolution, and frame rate controls"></a><br>
<strong>Export &amp; Share</strong>
</td>
</tr>
</table>

</details>

<a id="quick-start"></a>

## ⚡ Quick Start

### 1. Download Desktop App (Recommended)

Download the latest installers for **macOS (Apple Silicon / Intel)** and **Windows (x64)** from [**GitHub Releases**](https://github.com/ChenShuo2004/sig-dream/releases/latest) — includes the bundled local engine, native folder picker, and automatic local CLI agent discovery.

### 2. Run from Source

Requires **Node.js `>= 22.19.0`** and **FFmpeg / FFprobe** (`brew install ffmpeg` on macOS).

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

To launch the Electron desktop shell from source:

```bash
npm run build
cd desktop && npm install && npm run dev
```

<a id="first-shot"></a>

## 🎞️ Your First Shot

Try directing a short bookstore scene from a single character image. Every step keeps multiple takes so you can pick the best one before moving on.

1. **Import a character.** Create a new canvas, drop in a character reference image, and connect it to an image generation node.
2. **Lock the frame.** Prompt: *"Keep the character's hairstyle and outfit. Evening bookstore, standing sideways beside tall bookshelves, warm window light across the book spines."* Inspect consistency and framing.
3. **Bring it to life.** Connect the chosen still to a video generation node and prompt: *"Slow push-in camera, the character pulls out a book and looks down to open it. Single continuous shot."*
4. **Save & export.** Export the finished clip or archive the entire local project folder to keep editing later.

> Projects are stored locally by default. Remote model calls send only the prompt and referenced assets to the provider you configure.

<a id="agent-mcp"></a>

## 🤖 Connect Your Coding Agent (BYOA & MCP)

Configure your favorite coding agent, install built-in skills, and verify the MCP handshake in one command (see [`install.md`](install.md)):

```bash
npm run setup -- --host codex   # also: claude | agy | cursor | opencode | workbuddy | deepseek
npm run mcp:check
```

Then verify with a safe read-only prompt in your agent:

> Inspect the active canvas and report the project ID, total node count, and node breakdown by type. Do not modify the canvas or submit any generation jobs.

<a id="sponsors"></a>

## ❤️ Sponsors

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="Mozhenzhen AI Price & Authenticity Comparison">
      </a>
    </td>
    <td valign="middle">
      <b>Don't Overpay for AI | Mozhenzhen (模真真)</b><br>
      Free AI pricing &amp; authenticity comparison platform covering <b>2,000+ models · 350,000+ channels</b>, comparing official subscriptions, pay-as-you-go APIs, and relay providers with <b>100,000+ community reports</b>.<br><br>
      👉 Visit via the <a href="https://mozhenzhen.com/go/sig-dream">sig-dream partner link</a> before buying AI credits.
    </td>
  </tr>
</table>

<a id="features"></a>

## 🧩 Core Workspaces & Capabilities

| Workspace | Highlights |
| --- | --- |
| **Infinite Canvas** | Visual node graph for images, videos, audio, and scripts with multi-reference editing, grouping, and Agent orchestration. |
| **Master Studio** | End-to-end custom production studio with **LibTV generation**, **cross-shot scene replacement**, and a **coordination impact panel** to track downstream shot changes. |
| **3D Director Desk** | Zero-GPU 3D spatial blocking to lock character facing, camera focal length, and shot composition before AI video generation. |
| **Multi-Track Video Editor** | Trim, arrange, sync audio/subtitles, and export mastered MP4 cuts locally via FFmpeg. |
| **Drama Adaptation** | Break down reference videos, links, or outlines into editable multi-shot production graphs. |
| **Local Media & Skills** | Local-first asset library + built-in director, cinematography, and motion skills synced to `.agents/skills/`. |

## 🔌 Models & Providers (BYOK)

Bring your own keys with **zero mandatory login** across `600+` multimodal models:

- **Video**: MiniMax H3, HappyWan, MAGI-2, Seedance 2.5 / 2.0, Kling 4.5 / 3.0, LibTV generation, and more.
- **Image**: Nano Banana 3 / Pro, Seedream 5.0, GPT Image 2.6, FLUX, etc.
- **LLM & Audio**: OpenAI-compatible endpoints, Claude, Gemini, DeepSeek, Grok, TTS & lip-sync pipelines.

<a id="development"></a>

## 🛠️ Local Development & Verification

```bash
# Typecheck server + web
npm run typecheck

# Run unit & integration tests
npm test

# Production web build
npm run build

# Start local dev server + Vite frontend
npm run dev
```

<a id="enterprise"></a>

## 🏢 Enterprise Edition (Closed Source)

> [!IMPORTANT]
> **The Enterprise Edition is closed-source commercial software.** This repository is the open-source Community Edition (Apache-2.0) built for individual creators and local-first workflows. Team LAN asset libraries, direct NAS drag-to-NLE (Jianying / Premiere / DaVinci), multi-role RBAC & audit logs, and LAN GPU voice cloning / singing voice synthesis belong to the Enterprise Edition.

For enterprise demos, private on-premise deployment, or commercial licensing, contact [@ChenshuoAI](https://x.com/ChenshuoAI).

## ❓ FAQ

<details>
<summary><b>1. Where are my API keys and canvas projects stored?</b></summary>

All projects, assets, and provider configurations stay on your local machine by default. Remote requests are sent directly to the model providers you configure.

</details>

<details>
<summary><b>2. Where are the built-in skills stored and how do MCP agents use them?</b></summary>

Built-in skills live in `.agents/skills/<skill-name>/SKILL.md`. After running `npm run setup -- --host <your-agent>`, your coding agent can invoke both the skills and the 41 headless MCP tools directly.

</details>

## 🙏 License & Community

- Licensed under the [Apache-2.0 License](LICENSE).
- Maintained by [有温度AI (Warmth AI)](https://aiyouwendu.com/zh/products/sig-dream/) · Follow [@ChenshuoAI](https://x.com/ChenshuoAI) on X. Stars, Issues, and PRs are welcome!

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=ChenShuo2004/sig-dream&type=Date)](https://star-history.com/#ChenShuo2004/sig-dream&Date)

</div>
