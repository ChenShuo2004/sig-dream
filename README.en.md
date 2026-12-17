<div align="center">

<a href="docs/demos/00-fast-hype-promo.mp4">
  <img src="docs/screenshots/sig-dream-banner.png" alt="sig-dream | 8 Agents · 8 Video · 7 Image · 10 Text · 2 Audio · 3 Studios · 34 Skills" width="100%" />
</a>

**An open-source, local-first AI canvas and video studio**

Connect characters, settings and storyboards on one canvas. Pick a frame and turn it into your next shot.

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Latest Release](https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&color=111111&labelColor=e4e4e7&label=Release)](https://github.com/ChenShuo2004/sig-dream/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&color=18181b&labelColor=f4f4f5)](https://github.com/ChenShuo2004/sig-dream/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square&labelColor=f4f4f5&color=18181b)](LICENSE)
[![X](https://img.shields.io/badge/Follow-%40ChenshuoAI-111111?style=flat-square&logo=x&logoColor=white)](https://x.com/ChenshuoAI)

**[Download desktop app](https://github.com/ChenShuo2004/sig-dream/releases/latest)** · [Watch trailer](docs/demos/00-fast-hype-promo.mp4) · [Manual (Chinese)](docs/user-manual.md) · [Website](https://aiyouwendu.com/products/sig-dream/) · [Video tour](#video-tour) · [Workspace gallery](#workspace-gallery)

[Examples](#examples) · [Quick start](#quick-start) · [Your first shot](#your-first-shot) · [Connect an agent](#connect-an-agent) · [Workspaces](#workspaces)

</div>

## Video tour

Select a preview to open the full video.

| Trailer · 32s | Full walkthrough · 68s |
| --- | --- |
| [![Trailer · 32s](docs/screenshots/fast-hype-promo.gif)](docs/demos/00-fast-hype-promo.mp4) | [![Full walkthrough · 68s](docs/tour/overview.gif)](docs/demos/00-full-overview-promo.mp4) |

| Model setup | Infinite canvas | Replication and replacement |
| --- | --- | --- |
| [![Model setup](docs/demos/01-overview-and-config.gif)](docs/demos/01-overview-and-config.mp4) | [![Infinite canvas](docs/demos/02-infinite-canvas.gif)](docs/demos/02-infinite-canvas.mp4) | [![Replication and replacement](docs/demos/04-replication-and-replacement.gif)](docs/demos/04-replication-and-replacement.mp4) |

<details>
<summary><b>View all 72 entries and icons (models grouped by family, availability varies by provider)</b></summary>

[![sig-dream catalog](docs/screenshots/sig-dream-catalog.png)](docs/screenshots/sig-dream-catalog.png)

</details>

## Examples

| [Script Studio](docs/user-manual.md#script) | [Replication Studio](docs/user-manual.md#replication) | [Replacement Studio](docs/user-manual.md#replacement) |
| --- | --- | --- |
| [![Script Studio](docs/demos/03-script-studio.gif)](docs/demos/03-script-studio.mp4) | [![Replication Studio](docs/demos/04-replication-studio.gif)](docs/demos/04-replication-studio.mp4) | [![Replacement Studio](docs/demos/06-replacement-studio.gif)](docs/demos/06-replacement-studio.mp4) |
| Design the cast and locations, then break the script into 16 shots. | Study a chase scene and recreate its camera moves with your own character. | Compare the speaker, voice and lip movements before and after replacement. |

## Workspace gallery

Open each image at full resolution.

[![Home, prompt library and skills](docs/tour/workspace.jpg)](docs/tour/workspace.jpg)

[![Project map, nodes and reference editing](docs/tour/canvas.jpg)](docs/tour/canvas.jpg)

[![Script, replication and replacement studios](docs/tour/studios.jpg)](docs/tour/studios.jpg)

## Quick start

Start with the desktop app. You can import files and arrange nodes without Node.js, a database or an API key. [Configure a provider for generation](docs/user-manual.md#configuration)

| Platform | Download | Notes |
| --- | --- | --- |
| **macOS (Apple Silicon)** | `sig-dream-*-mac-arm64.dmg` | Drag to Applications and launch — built-in local server, CORS proxy & window-state persistence |
| **macOS (Intel)** | `sig-dream-*-mac-x64.dmg` | Same as above |
| **Windows (x64)** | `sig-dream-*-win-x64-setup.exe` / `.zip` | NSIS installer or portable zip archive |
| **Linux (x64)** | `sig-dream-*-linux-x64.AppImage` / `.deb` | Standalone desktop package |

[Installation and troubleshooting](docs/user-manual.md#installation)

<details>
<summary><b>Portable web bundle · Node.js 20+</b></summary>

Download `sig-dream-*-web-portable.zip` from [**Releases**](https://github.com/ChenShuo2004/sig-dream/releases/latest), unzip, and run:

- **macOS**: Double-click `启动-macOS.command`
- **Windows**: Double-click `启动-Windows.bat`
- **Linux / Terminal**: Run `./start.sh`

</details>

<details>
<summary><b>Docker Compose</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm run access:init
docker compose up -d
```

Open http://localhost:3000 and sign in with the password in `.env`. Keep this file private.

</details>

<details>
<summary><b>Run from source · Node.js 22+ recommended</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

</details>

## Your first shot

1. Drop a character image onto a new canvas and connect it to an image node that accepts references.
2. Try “Keep the hairstyle and outfit. Show the character in profile by a bookstore shelf at dusk, with window light on the spines.” Check the framing and likeness.
3. Connect your favorite image to an image-to-video node. Try “Slowly push in as the character pulls out a book and opens it. One continuous shot.”
4. Download the clip and [export the editable project as a ZIP](docs/user-manual.md#backup).

> Projects stay on your device by default. Remote models receive your prompts and required media. Provider charges may apply.

## Connect an agent

Keep sig-dream running. Open **Agent → Connect**, copy the MCP configuration for your client and refresh its tools. Once `infinite-canvas` appears, try this read-only check.

> Read the current canvas. Report the project ID, total node count and counts by type. Do not edit anything or submit generation jobs.

Codex · Claude · Cursor · Grok Build · OpenCode · Antigravity · Muse Code · Pi — [Connection guide](docs/agent-connections.md)

## Sponsor

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="Mozhenzhen AI price comparison and model verification">
      </a>
    </td>
    <td valign="middle">
      <b>Spend Smarter on AI | Mozhenzhen</b><br>
      Free AI price comparison and model verification: <b>2,000+ models · 350,000+ channels</b> covering official subscriptions, pay-as-you-go APIs, and packages; <b>5,000+ relay providers · 100,000 reports</b> for model checks and user reviews. Browse <b>1,200+ sellers · 20,000+ listings</b> for accounts and top-ups, plus daily free-credit deals. Mozhenzhen does not sell AI services; rankings are based on data.<br><br>
      👉 Visit Mozhenzhen via the <a href="https://mozhenzhen.com/go/sig-dream">sig-dream partner link</a> to check prices, model authenticity, and reviews before buying.
    </td>
  </tr>
</table>

## Workspaces

[Home](docs/screenshots/home-overview-light.jpg) · [Skills](docs/screenshots/skills-center-dark.jpg) · [Comparison](https://aiyouwendu.com/guides/sig-dream-vs-comfyui-vs-invokeai/)

<a href="docs/demos/02-infinite-canvas.mp4">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/canvas-edit.png" />
    <img src="docs/screenshots/canvas-edit-light.jpg" alt="Editing a reference image on the canvas" width="100%" />
  </picture>
</a>

| Workspace | Route | What it does |
| --- | --- | --- |
| **Infinite Canvas** | `/canvas` | Connect image, video, audio, and text nodes; group references, mask editing, and Canvas Agent orchestration. |
| **Script Studio** | `/studio/script` | Turn scripts into consistent character, scene, prop sheets, and episode storyboards. |
| **Replication Studio** | `/studio/replication` | Break down reference videos into shot-by-shot prompts and regenerate individual segments. |
| **Replacement Studio** | `/studio/replacement` | Swap subjects/voices or clone voice timbre across supported providers. |
| **Image & Video** | `/image` · `/video` | Dedicated generation workbenches with first/last-frame & multi-reference modes and automatic task resumption. |
| **Built-in Skills** | `/skills` | 34 preloaded creative & animation Skills (synced to `.agents/skills/`) with category filters, one-click copy, and direct MCP Agent support. |
| **Local Assets** | `/assets` | Organize reusable images, videos, and character sheets locally in your browser. |

---

## Supported Models & Providers

Click the top-right **⚙️ Settings** icon (or **Configure Providers** on the home screen) to add any provider (Base URL + API Key):

- **Standard APIs**: OpenAI-compatible endpoints, Google Gemini, DeepSeek, OpenRouter, etc.
- **Video & Workflow Providers**: Volcengine Ark (Seedance 2.0), RunningHub (ComfyUI workflows & video editing), MiniMax H3, and compatible relays.
- **Built-in CORS Proxy**: Dev mode, production server, Web Portable, and Desktop builds all bundle [`server/proxy.mjs`](server/proxy.mjs) with zero external dependencies.

---

## Development, Testing & Packaging

```bash
# Typecheck & unit tests
npm run typecheck
npm test

# End-to-end UI smoke suite (no API key required)
npm run test:smoke

# Production build & local server
npm run build
npm run start:open

# Build cross-platform Web Portable archive
npm run build:portable

# Run or package Electron desktop app (run `cd desktop && npm install` once first)
npm run desktop:dev
npm run desktop:mac
npm run desktop:win
npm run desktop:linux

# Sync version across package.json, desktop/package.json, and VERSION
npm run version:sync -- 0.3.4
```

---

## Enterprise Edition (Closed-Source)

> [!IMPORTANT]
> **The Enterprise Edition is closed-source and not open-sourced.** This repository contains the MIT-licensed, zero-database Community Edition for local single-user creation. The LAN NAS asset hub, drag-to-NLE team desktop, RBAC permissions, and voice/cover studio shown below belong to the commercial Enterprise Edition.

**From Script to Final Cut. All on One Canvas.**<br/>
Infinite Canvas × LAN Asset Library × Cross-Platform Team Desktop

<img src="docs/screenshots/enterprise-promo.gif" alt="sig-dream Enterprise promo preview: From Script to Final Cut. All on One Canvas." width="1000">

### Community Edition vs. Enterprise Edition

| Feature | Community Edition (This Repo · MIT) | Enterprise Edition (Closed-Source) |
| --- | --- | --- |
| License | MIT open source, ready-to-run locally | Commercial closed-source license (source not public) |
| Canvas & Studios | Infinite canvas, image/video gen, 34+ built-in creative & motion skills, Script/Replication/Replacement studios | Everything in Community + shared team canvases & full-pipeline production orchestration |
| Distribution & Desktop | Web Portable, Docker, standalone macOS / Windows / Linux desktop app | Team desktop client with LAN NAS library & direct drag-to-NLE editing |
| LAN Asset Hub & NAS | Local IndexedDB storage + JSON / WebDAV backup | PostgreSQL metadata + LAN file machine (NAS direct transfer, auto thumbnails & H.264 previews; originals stay on LAN) |
| Permissions & Audit | No login required (single user) | Dual isolated libraries, 4 roles / 30 granular permissions, full operation audit logs |
| Voice & Cover Studio | — | Local GPU inference (Seed-VC zero-shot timbre conversion + SVS lyric-rewrite cover & A/B compare) |
| Deployment & Support | GitHub Issues community | Private on-premise LAN deployment, multi-node setup & dedicated commercial support |

For full-HD demos, private LAN deployment, or commercial licensing, reach out to [@ChenshuoAI](https://x.com/ChenshuoAI) on X.

---

## FAQ

<details>
<summary><b>Where are my API keys and projects stored?</b></summary>

Projects and provider settings are stored locally by default. Remote generation sends the required inputs to your provider. WebDAV backups go to the server you configure.

</details>

<details>
<summary><b>Does the desktop app keep my data and window size after restarting?</b></summary>

Yes. The desktop app binds a stable loopback origin (`http://127.0.0.1:28430`) and persists window bounds automatically. If port `28430` is occupied by another process, the desktop app warns you explicitly so your original local storage remains intact once the port is freed.

</details>

<details>
<summary><b>Should I upgrade from v0.2.0?</b></summary>

Yes. `v0.2.0` was an early build coupled to an older backend architecture. Starting from `v0.3.0`, the open-source edition is completely zero-database and local-first out of the box.

</details>

---

## Credits & License

- Built on [basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas) (MIT License), extended with Script / Replication / Replacement studios, multi-provider video adapters, and out-of-the-box desktop/portable packaging. Original license preserved at [LICENSE.upstream-infinite-canvas](LICENSE.upstream-infinite-canvas).
- Licensed under the [MIT License](LICENSE) · Created & maintained by [Warmth Visual](https://aiyouwendu.com/products/sig-dream/).

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=ChenShuo2004/sig-dream&type=Date)](https://star-history.com/#ChenShuo2004/sig-dream&Date)

</div>
