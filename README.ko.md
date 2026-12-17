<div align="center">

<a href="docs/demos/00-fast-hype-promo.mp4">
  <img src="docs/screenshots/sig-dream-banner.png" alt="sig-dream | 8 Agents · 8 Video · 7 Image · 10 Text · 2 Audio · 3 Studios · 34 Skills" width="100%" />
</a>

**로컬 우선 오픈 소스 AI 무한 캔버스와 영상 스튜디오**

캐릭터와 배경, 스토리보드를 한 캔버스에 연결하고 마음에 드는 이미지로 다음 장면을 만드세요.

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Latest Release](https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&color=111111&labelColor=e4e4e7&label=Release)](https://github.com/ChenShuo2004/sig-dream/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&color=18181b&labelColor=f4f4f5)](https://github.com/ChenShuo2004/sig-dream/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square&labelColor=f4f4f5&color=18181b)](LICENSE)
[![X](https://img.shields.io/badge/Follow-%40ChenshuoAI-111111?style=flat-square&logo=x&logoColor=white)](https://x.com/ChenshuoAI)

**[데스크톱 앱 다운로드](https://github.com/ChenShuo2004/sig-dream/releases/latest)** · [소개 영상](docs/demos/00-fast-hype-promo.mp4) · [사용 설명서(중국어)](docs/user-manual.md) · [공식 사이트](https://aiyouwendu.com/ko/products/sig-dream/) · [영상 데모](#영상-데모) · [작업 공간 둘러보기](#작업-공간-둘러보기)

[제작 사례](#제작-사례) · [빠른 시작](#빠른-시작) · [첫 장면 만들기](#첫-장면-만들기) · [에이전트 연결](#에이전트-연결) · [주요 기능](#주요-기능)

</div>

## 영상 데모

미리보기를 누르면 전체 영상이 열립니다.

| 예고편 · 32초 | 전체 제품 소개 · 68초 |
| --- | --- |
| [![예고편 · 32초](docs/screenshots/fast-hype-promo.gif)](docs/demos/00-fast-hype-promo.mp4) | [![전체 제품 소개 · 68초](docs/tour/overview.gif)](docs/demos/00-full-overview-promo.mp4) |

| 모델 설정 | 무한 캔버스 | 복제 및 교체 |
| --- | --- | --- |
| [![모델 설정](docs/demos/01-overview-and-config.gif)](docs/demos/01-overview-and-config.mp4) | [![무한 캔버스](docs/demos/02-infinite-canvas.gif)](docs/demos/02-infinite-canvas.mp4) | [![복제 및 교체](docs/demos/04-replication-and-replacement.gif)](docs/demos/04-replication-and-replacement.mp4) |

<details>
<summary><b>전체 72개 항목과 아이콘 보기 (모델은 시리즈별 집계, 제공업체에 따라 지원 범위가 달라집니다)</b></summary>

[![sig-dream catalog](docs/screenshots/sig-dream-catalog.png)](docs/screenshots/sig-dream-catalog.png)

</details>

## 제작 사례

| [대본 스튜디오](docs/user-manual.md#script) | [복제 스튜디오](docs/user-manual.md#replication) | [교체 스튜디오](docs/user-manual.md#replacement) |
| --- | --- | --- |
| [![대본 스튜디오](docs/demos/03-script-studio.gif)](docs/demos/03-script-studio.mp4) | [![복제 스튜디오](docs/demos/04-replication-studio.gif)](docs/demos/04-replication-studio.mp4) | [![교체 스튜디오](docs/demos/06-replacement-studio.gif)](docs/demos/06-replacement-studio.mp4) |
| 캐릭터와 배경을 정하고 대본을 16개 숏으로 나눕니다. | 추격 장면의 동작과 카메라 움직임을 분석해 내 캐릭터로 재현합니다. | 교체 전후의 인물과 목소리, 입 모양을 비교합니다. |

## 작업 공간 둘러보기

이미지를 클릭하면 원본 크기로 볼 수 있습니다.

[![홈, 프롬프트 라이브러리 및 스킬](docs/tour/workspace.jpg)](docs/tour/workspace.jpg)

[![캔버스 전체 보기, 노드 및 참조 이미지 편집](docs/tour/canvas.jpg)](docs/tour/canvas.jpg)

[![대본, 복제 및 교체 스튜디오](docs/tour/studios.jpg)](docs/tour/studios.jpg)

## 빠른 시작

데스크톱 앱은 Node.js나 데이터베이스 설치 없이 실행됩니다. 파일을 가져오고 노드를 정리할 때는 API 키가 필요 없습니다. [생성용 모델 설정](docs/user-manual.md#configuration)

- **macOS**: `sig-dream-*-mac-arm64.dmg` (Apple Silicon) / `sig-dream-*-mac-x64.dmg` (Intel)
- **Windows**: `sig-dream-*-win-x64-setup.exe` / `sig-dream-*-win-x64.zip`
- **Linux**: `sig-dream-*-linux-x64.AppImage` / `.deb`

[설치 안내](docs/user-manual.md#installation)

<details>
<summary><b>웹 포터블 패키지 · Node.js 20+</b></summary>

Releases에서 `sig-dream-*-web-portable.zip`을 받아 압축을 풀고 실행 스크립트(`启动-macOS.command` / `启动-Windows.bat` / `./start.sh`)를 실행하세요.

</details>

<details>
<summary><b>Docker Compose</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm run access:init
docker compose up -d
```

http://localhost:3000 에서 `.env`의 비밀번호로 로그인하세요. 이 파일은 공개하지 마세요.

</details>

<details>
<summary><b>소스에서 실행 · Node.js 22+ 권장</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

</details>

## 첫 장면 만들기

1. 새 캔버스에 캐릭터 이미지를 끌어다 놓고 참조 이미지를 지원하는 이미지 생성 노드에 연결합니다.
2. “머리 모양과 옷차림을 유지한다. 해 질 무렵 서점 책장 앞에 옆으로 서 있다. 창문으로 들어온 빛이 책등을 비춘다.”라고 입력하고 인물과 구도를 확인합니다.
3. 선택한 이미지를 영상 생성 노드에 연결합니다. “카메라가 천천히 다가간다. 인물이 책 한 권을 꺼내 고개를 숙이고 펼친다. 한 컷으로 이어진다.”
4. 영상을 다운로드하고 [프로젝트를 ZIP으로 내보냅니다](docs/user-manual.md#backup).

> 프로젝트는 기본적으로 기기에 저장됩니다. 원격 모델을 사용하면 프롬프트와 필요한 자료가 서비스 제공업체에 전송되며 요금이 발생할 수 있습니다.

## 에이전트 연결

앱을 실행한 상태에서 **Agent → 연결** 메뉴에서 클라이언트용 MCP 설정을 복사합니다. 도구를 새로 고친 뒤 `infinite-canvas`가 보이면 아래 지시로 확인하세요.

> 현재 캔버스의 프로젝트 ID와 전체 노드 수, 유형별 개수를 알려 주세요. 캔버스를 수정하거나 생성 작업을 제출하지 마세요.

Codex · Claude · Cursor · Grok Build · OpenCode · Antigravity · Muse Code · Pi — [연결 안내](docs/agent-connections.md)

## 스폰서

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="Mozhenzhen AI 가격 비교 및 모델 검증 플랫폼">
      </a>
    </td>
    <td valign="middle">
      <b>AI 비용 낭비 없이 비교｜模真真 (Mozhenzhen)</b><br>
      무료 AI 가격 비교 및 모델 검증 플랫폼: <b>2,000+ 모델 · 35만+ 채널</b>의 공식 구독·종량제 API·패키지 가격을 한눈에 비교하고, <b>5,000+ 중계 사이트 · 10만 건 리포트</b>로 모델 진위와 실제 사용자 후기를 확인할 수 있습니다. <b>1,200+ 판매처 · 2만+ 상품</b>의 계정/충전 가이드와 매일 업데이트되는 무료 크레딧 혜택도 제공합니다. 자체 AI 서비스를 판매하지 않으며 오직 데이터로만 순위를 매깁니다.<br><br>
      👉 <a href="https://mozhenzhen.com/go/sig-dream">sig-dream 전용 링크로 Mozhenzhen 방문하기</a> (결제 전 가격·진위·후기 확인)
    </td>
  </tr>
</table>

## 주요 기능

[홈](docs/screenshots/home-overview-light.jpg) · [스킬](docs/screenshots/skills-center-dark.jpg) · [비교 가이드](https://aiyouwendu.com/ko/guides/sig-dream-vs-comfyui-vs-invokeai/)

<a href="docs/demos/02-infinite-canvas.mp4">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/canvas-edit.png" />
    <img src="docs/screenshots/canvas-edit-light.jpg" alt="캔버스에서 참조 이미지 편집" width="100%" />
  </picture>
</a>

- **무한 캔버스 (`/canvas`)**: 이미지·영상·텍스트 노드 연결, 그룹 참조, 마스크 편집, Canvas Agent 협업.
- **3대 스튜디오 (`/studio/*`)**: 대본 스튜디오(캐릭터/배경/스토리보드 생성), 복제 스튜디오, 교체 스튜디오.
- **34+ 내장 Skill 센터 & 로컬 자산 (`/skills`, `/assets`)**: 창작 워크플로우, 해부학/스토리보드 기법 및 18개 모션·3D 엔진 Skill을 `.agents/skills/`에 기본 내장.
- **내장 로컬 CORS 프록시 ([`server/proxy.mjs`](server/proxy.mjs))**: OpenAI 호환 / Gemini / DeepSeek / Volcengine (Seedance 2.0) / RunningHub 등을 별도 백엔드 없이 바로 호출할 수 있습니다.

## 엔터프라이즈 에디션 (비공개 상용)

이 저장소는 개인 및 로컬 워크플로우용 MIT 오픈소스 커뮤니티 에디션입니다. 팀용 LAN NAS 자산 허브, 역할 기반 권한 및 감사 로그, 음성 클로닝/커버 스튜디오는 비공개 상용 엔터프라이즈 에디션에 포함됩니다. 자세한 내용은 [README.en.md](README.en.md) 또는 [@ChenshuoAI](https://x.com/ChenshuoAI) 를 참고하세요.

## 라이선스

[basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas)(MIT License)를 기반으로 확장 개발했습니다. 원본 라이선스는 [LICENSE.upstream-infinite-canvas](LICENSE.upstream-infinite-canvas)에 보존되며, 본 프로젝트는 [MIT License](LICENSE)를 따릅니다.
