<p align="center">
  <img src="docs/assets/readme/sig-dream-hero.jpg" width="100%" alt="sig-dream — ローカルファーストのオープンソース AI 無限キャンバス・3D ディレクター・動画編集スタジオ">
</p>

<p align="center"><strong>🎬 ローカルファーストのオープンソース AI 無限キャンバス・3D ディレクター・マルチトラック動画編集 &amp; 22+ BYOA Agent スタジオ</strong></p>

<p align="center">キャラクター設定、シーン、絵コンテを 1 枚のキャンバスで接続。気に入った 1 枚を選んで、次のカットを演出しましょう。</p>

<p align="center">
  <a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><img src="https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&amp;color=111111&amp;labelColor=e4e4e7&amp;label=Release" alt="Latest Release"></a>
  <a href="https://github.com/ChenShuo2004/sig-dream/stargazers"><img src="https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&amp;color=18181b&amp;labelColor=f4f4f5" alt="GitHub Stars"></a>
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.19+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.ja.svg" alt="Apache 2.0 ライセンス"></a>
  <a href="https://x.com/ChenshuoAI"><img src="https://img.shields.io/badge/X-@ChenshuoAI-111111?style=flat-square&amp;logo=x&amp;logoColor=white" alt="@ChenshuoAI"></a>
</p>

<p align="center"><a href="https://github.com/ChenShuo2004/sig-dream/releases/latest"><strong>デスクトップ版をダウンロード</strong></a> · <a href="https://aiyouwendu.com/zh/products/sig-dream/">公式サイト</a> · <a href="#workspace">ワークスペース</a> · <a href="#quick-start">クイックスタート</a> · <a href="#agent-mcp">Agent &amp; MCP</a> · <a href="#sponsors">スポンサー</a> · <a href="#enterprise">エンタープライズ版</a></p>

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [한국어](README.ko.md)

</div>

# 🎬 sig-dream とは

✨ **sig-dream** は、**ローカルファーストのオープンソース AI 無限キャンバス＆フルスタック映像制作スタジオ**です。**Master Studio**、**3D ディレクター**、**マルチトラック動画編集**、**LibTV 生成**、**クロスショット背景差し替え＆連動影響パネル**、そして **22+ ローカル BYOA コーディング Agent** を 1 つのワークスペースに統合しています。

- 🎨 **無限キャンバスとノード DAG。** キャラクター・シーン・台本・動画・音声を 1 枚のキャンバスで接続し、複数テイクを比較しながら次のカットへ進められます。
- 🎥 **Master Studio & 3D ディレクター。** 3D 空間でカメラアングルや焦点距離を事前に固定し、クロスショット背景差し替えと連動影響チェック、内蔵マルチトラック編集まで完結します。
- 🤖 **ネイティブ BYOA（22+ Agent & 41 MCP ツール）。** **Codex**、**Claude Code**、**Antigravity**、**Cursor**、**OpenCode**、**DeepSeek**、**WorkBuddy** から直接キャンバスや映像生成を操作できます。
- 💻 **ローカルファースト＆BYOK。** ローカルフォルダ管理＋macOS / Windows デスクトップアプリ。ログイン不要の **100% BYOK**（600+ モデル）に対応しています。

<a id="workspace"></a>

## 🎛️ sig-dream ワークスペース

<details open>
<summary><strong>画面プレビュー（7 枚）</strong></summary>

<table width="100%">
<tr>
<td colspan="2">
<a href="docs/assets/readme/workspace.ja.webp"><img src="docs/assets/readme/workspace.ja.webp" width="100%" alt="sig-dream 無限キャンバス"></a><br>
<strong>無限キャンバス</strong>
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/director-3d.ja.webp"><img src="docs/assets/readme/studio/director-3d.ja.webp" width="100%" alt="3D ディレクターデスク"></a><br>
<strong>3D ディレクターデスク</strong>
</td>
</tr>
<tr>
<td colspan="2">
<a href="docs/assets/readme/studio/editor.ja.webp"><img src="docs/assets/readme/studio/editor.ja.webp" width="100%" alt="マルチトラック動画エディタ"></a><br>
<strong>マルチトラック動画エディタ</strong>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/home.ja.webp"><img src="docs/assets/readme/studio/home.ja.webp" width="100%" alt="ホーム画面"></a><br>
<strong>ホーム</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/adapt.ja.webp"><img src="docs/assets/readme/studio/adapt.ja.webp" width="100%" alt="ドラマ翻案ワークスペース"></a><br>
<strong>参考動画・ドラマ翻案</strong>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/media.ja.webp"><img src="docs/assets/readme/studio/media.ja.webp" width="100%" alt="プロジェクトメディア"></a><br>
<strong>プロジェクトメディア</strong>
</td>
<td width="50%" valign="top">
<a href="docs/assets/readme/studio/export.ja.webp"><img src="docs/assets/readme/studio/export.ja.webp" width="100%" alt="書き出しと共有"></a><br>
<strong>書き出しと共有</strong>
</td>
</tr>
</table>

</details>

<a id="quick-start"></a>

## ⚡ クイックスタート

### 1. デスクトップ版をダウンロード（推奨）

[**GitHub Releases**](https://github.com/ChenShuo2004/sig-dream/releases/latest) から **macOS（Apple Silicon / Intel）** または **Windows（x64）** インストーラーをダウンロードしてください。

### 2. ソースから起動

**Node.js `>= 22.19.0`** と **FFmpeg / FFprobe** が必要です。

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

<a id="agent-mcp"></a>

## 🤖 Agent 接続（BYOA & MCP）

```bash
npm run setup -- --host codex   # claude | agy | cursor | opencode | workbuddy | deepseek にも対応
npm run mcp:check
```

<a id="sponsors"></a>

## ❤️ スポンサー

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="Mozhenzhen AI 価格比較プラットフォーム">
      </a>
    </td>
    <td valign="middle">
      <b>Mozhenzhen（模真真）</b><br>
      2,000+ モデル・35 万+ チャネルの価格と信頼性を比較できる無料 AI 比較プラットフォーム。<br><br>
      👉 <a href="https://mozhenzhen.com/go/sig-dream">sig-dream 専用リンクからアクセス</a>
    </td>
  </tr>
</table>

<a id="enterprise"></a>

## 🏢 エンタープライズ版（非公開）

> [!IMPORTANT]
> **エンタープライズ版はクローズドソースの商用版です。** 本リポジトリは個人・ローカル制作向けのオープンソース版（Apache-2.0）です。チーム向け LAN アセットライブラリ、NAS 直結・編集ソフトへの直接ドラッグ、権限管理・監査ログ、LAN GPU 音声クローン等はエンタープライズ版で提供されます。お問い合わせは [@ChenshuoAI](https://x.com/ChenshuoAI) まで。

## 🙏 ライセンス

- [Apache-2.0 License](LICENSE) · Maintained by [有温度AI](https://aiyouwendu.com/zh/products/sig-dream/) ([@ChenshuoAI](https://x.com/ChenshuoAI)).

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=ChenShuo2004/sig-dream&type=Date)](https://star-history.com/#ChenShuo2004/sig-dream&Date)

</div>
