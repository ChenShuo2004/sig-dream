<p align="center">
  <img src="docs/assets/readme/sig-dream-hero.jpg" width="100%" alt="sig-dream — 로컬 퍼스트 오픈소스 AI 무한 캔버스, 3D 디렉터, 멀티트랙 영상 편집 & 22+ BYOA 에이전트 스튜디오">
</p>

<p align="center"><strong>🎬 로컬 퍼스트 오픈소스 AI 무한 캔버스, 3D 디렉터, 멀티트랙 영상 편집 &amp; 22+ BYOA 에이전트 스튜디오</strong></p>

<p align="center">캐릭터 시트, 배경, 스토리보드를 하나의 캔버스에 연결하세요. 마음에 드는 컷을 골라 다음 샷을 바로 연출할 수 있습니다.</p>

<p align="center">
  <a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><img src="https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&amp;color=111111&amp;labelColor=e4e4e7&amp;label=Release" alt="Latest Release"></a>
  <a href="https://github.com/ChenShuo2004/sig-dream/stargazers"><img src="https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&amp;color=18181b&amp;labelColor=f4f4f5" alt="GitHub Stars"></a>
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.19+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.ko.svg" alt="Apache 2.0 라이선스"></a>
  <a href="https://x.com/ChenshuoAI"><img src="https://img.shields.io/badge/X-@ChenshuoAI-111111?style=flat-square&amp;logo=x&amp;logoColor=white" alt="@ChenshuoAI"></a>
</p>

<p align="center"><a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><strong>데스크톱 다운로드</strong></a> · <a href="https://aiyouwendu.com/zh/products/sig-dream/">공식 사이트</a> · <a href="#workspace">작업 화면</a> · <a href="#quick-start">빠른 시작</a> · <a href="#agent-mcp">에이전트 &amp; MCP</a> · <a href="#sponsors">스폰서</a> · <a href="#enterprise">엔터프라이즈</a></p>

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **한국어**

</div>

# 🎬 sig-dream 소개

✨ **sig-dream**은 **로컬 퍼스트 오픈소스 AI 무한 캔버스 & 올인원 영상 스튜디오**입니다. **Master Studio**, **3D 디렉터**, **멀티트랙 영상 편집**, **LibTV 생성**, **크로스샷 배경 교체 및 연동 영향 패널**, 그리고 **22+ 로컬 BYOA 코딩 에이전트**를 하나의 워크스페이스에 통합했습니다.

- 🎨 **무한 캔버스 & 노드 DAG.** 캐릭터, 배경, 대본, 영상, 오디오를 한 캔버스에 연결하고 여러 버전을 비교하며 다음 샷을 이어갈 수 있습니다.
- 🎥 **Master Studio & 3D 디렉터.** 3D 공간에서 카메라 구도와 초점 거리를 먼저 고정하고, 크로스샷 배경 교체와 연동 영향 분석, 내장 멀티트랙 타임라인 편집까지 한 번에 처리합니다.
- 🤖 **네이티브 BYOA (22+ 에이전트 & 41개 MCP 도구).** **Codex**, **Claude Code**, **Antigravity**, **Cursor**, **OpenCode**, **DeepSeek**, **WorkBuddy**에서 캔버스와 영상 파이프라인을 직접 제어합니다.
- 💻 **로컬 퍼스트 & BYOK.** 로컬 폴더 저장 + macOS / Windows Electron 데스크톱 앱. 로그인 없는 **100% BYOK**(600+ 모델)를 지원합니다.

<a id="workspace"></a>

## 🎛️ sig-dream 작업 화면

<details open>
<summary><strong>화면 미리보기 (7장)</strong></summary>

<table width="100%">
<tr>
<td colspan="2">
<a href="docs/assets/readme/workspace.ko.webp"><img src="docs/assets/readme/workspace.ko.webp" width="100%" alt="sig-dream 무한 캔버스"></a><br>
<strong>무한 캔버스</strong>
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/director-3d.ko.webp"><img src="docs/assets/readme/studio/director-3d.ko.webp" width="100%" alt="3D 디렉터 데스크"></a><br>
<strong>3D 디렉터 데스크</strong>
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/editor.ko.webp"><img src="docs/assets/readme/studio/editor.ko.webp" width="100%" alt="멀티트랙 영상 편집기"></a><br>
<strong>멀티트랙 영상 편집기</strong>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/home.ko.webp"><img src="docs/assets/readme/studio/home.ko.webp" width="100%" alt="홈"></a><br>
<strong>홈</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/adapt.ko.webp"><img src="docs/assets/readme/studio/adapt.ko.webp" width="100%" alt="드라마 각색"></a><br>
<strong>참고 영상 / 드라마 각색</strong>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/media.ko.webp"><img src="docs/assets/readme/studio/media.ko.webp" width="100%" alt="프로젝트 미디어"></a><br>
<strong>프로젝트 미디어</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/export.ko.webp"><img src="docs/assets/readme/studio/export.ko.webp" width="100%" alt="내보내기 및 공유"></a><br>
<strong>내보내기 및 공유</strong>
</td>
</tr>
</table>

</details>

<a id="quick-start"></a>

## ⚡ 빠른 시작

### 1. 데스크톱 앱 다운로드 (권장)

[**GitHub Releases**](https://github.com/ChenShuo2004/sig-dream/releases/latest)에서 **macOS (Apple Silicon / Intel)** 또는 **Windows (x64)** 설치 파일을 다운로드하세요.

### 2. 소스에서 실행

**Node.js `>= 22.19.0`** 및 **FFmpeg / FFprobe**가 필요합니다.

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

<a id="agent-mcp"></a>

## 🤖 에이전트 연결 (BYOA & MCP)

```bash
npm run setup -- --host codex   # claude | agy | cursor | opencode | workbuddy | deepseek 지원
npm run mcp:check
```

<a id="sponsors"></a>

## ❤️ 스폰서

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="Mozhenzhen AI 가격 비교 플랫폼">
      </a>
    </td>
    <td valign="middle">
      <b>Mozhenzhen (模真真)</b><br>
      2,000+ 모델 · 35만+ 채널의 가격과 진위를 비교할 수 있는 무료 AI 비교 플랫폼입니다.<br><br>
      👉 <a href="https://mozhenzhen.com/go/sig-dream">sig-dream 전용 링크로 방문하기</a>
    </td>
  </tr>
</table>

<a id="enterprise"></a>

## 🏢 엔터프라이즈 에디션 (비공개)

> [!IMPORTANT]
> **엔터프라이즈 에디션은 비공개 상용 버전입니다.** 본 저장소는 개인·로컬 창작자를 위한 오픈소스 커뮤니티 에디션(Apache-2.0)입니다. 팀 LAN 에셋 라이브러리, NAS 직결 및 편집 소프트웨어 드래그, 다중 권한 감사, LAN GPU 보이스 클로닝은 엔터프라이즈 에디션에 포함됩니다. 문의: [@ChenshuoAI](https://x.com/ChenshuoAI).

## 🙏 라이선스

- [Apache-2.0 License](LICENSE) · Maintained by [有温度AI](https://aiyouwendu.com/zh/products/sig-dream/) ([@ChenshuoAI](https://x.com/ChenshuoAI)).

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=ChenShuo2004/sig-dream&type=Date)](https://star-history.com/#ChenShuo2004/sig-dream&Date)

</div>
