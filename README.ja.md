<div align="center">

<a href="docs/demos/00-fast-hype-promo.mp4">
  <img src="docs/screenshots/sig-dream-banner.png" alt="sig-dream | 8 Agents · 8 Video · 7 Image · 10 Text · 2 Audio · 3 Studios · 34 Skills" width="100%" />
</a>

**ローカルファーストのオープンソース AI 無限キャンバス＆動画スタジオ**

キャラクター、背景、絵コンテをひとつのキャンバスに並べ、気に入った一枚から次のカットを作れます。

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Latest Release](https://img.shields.io/github/v/release/ChenShuo2004/sig-dream?style=flat-square&color=111111&labelColor=e4e4e7&label=Release)](https://github.com/ChenShuo2004/sig-dream/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/ChenShuo2004/sig-dream?style=flat-square&color=18181b&labelColor=f4f4f5)](https://github.com/ChenShuo2004/sig-dream/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square&labelColor=f4f4f5&color=18181b)](LICENSE)
[![X](https://img.shields.io/badge/Follow-%40ChenshuoAI-111111?style=flat-square&logo=x&logoColor=white)](https://x.com/ChenshuoAI)

**[デスクトップ版を入手](https://github.com/ChenShuo2004/sig-dream/releases/latest)** · [紹介動画](docs/demos/00-fast-hype-promo.mp4) · [マニュアル（中国語）](docs/user-manual.md) · [公式サイト](https://aiyouwendu.com/ja/products/sig-dream/) · [動画デモ](#動画デモ) · [ワークスペース一覧](#ワークスペース一覧)

[制作例](#制作例) · [クイックスタート](#クイックスタート) · [最初のカット](#最初のカット) · [エージェント連携](#エージェント連携) · [主な機能](#主な機能)

</div>

## 動画デモ

プレビューをクリックすると動画全編を開けます。

| 紹介映像 · 32秒 | 製品ツアー · 68秒 |
| --- | --- |
| [![紹介映像 · 32秒](docs/screenshots/fast-hype-promo.gif)](docs/demos/00-fast-hype-promo.mp4) | [![製品ツアー · 68秒](docs/tour/overview.gif)](docs/demos/00-full-overview-promo.mp4) |

| モデル設定 | 無限キャンバス | リメイクと差し替え |
| --- | --- | --- |
| [![モデル設定](docs/demos/01-overview-and-config.gif)](docs/demos/01-overview-and-config.mp4) | [![無限キャンバス](docs/demos/02-infinite-canvas.gif)](docs/demos/02-infinite-canvas.mp4) | [![リメイクと差し替え](docs/demos/04-replication-and-replacement.gif)](docs/demos/04-replication-and-replacement.mp4) |

<details>
<summary><b>全72項目とアイコンを見る（モデルはシリーズ別、利用可否は提供元によります）</b></summary>

[![sig-dream catalog](docs/screenshots/sig-dream-catalog.png)](docs/screenshots/sig-dream-catalog.png)

</details>

## 制作例

| [脚本スタジオ](docs/user-manual.md#script) | [リメイクスタジオ](docs/user-manual.md#replication) | [差し替えスタジオ](docs/user-manual.md#replacement) |
| --- | --- | --- |
| [![脚本スタジオ](docs/demos/03-script-studio.gif)](docs/demos/03-script-studio.mp4) | [![リメイクスタジオ](docs/demos/04-replication-studio.gif)](docs/demos/04-replication-studio.mp4) | [![差し替えスタジオ](docs/demos/06-replacement-studio.gif)](docs/demos/06-replacement-studio.mp4) |
| 登場人物と舞台を決め、脚本を16カットに分解。 | 追跡シーンの動きとカメラワークを分析し、自分のキャラクターで再現。 | 差し替え前後の人物、声、口の動きを比較。 |

## ワークスペース一覧

画像をクリックすると原寸で表示されます。

[![ホーム、プロンプト集、スキル](docs/tour/workspace.jpg)](docs/tour/workspace.jpg)

[![全体図、ノード、参照画像の編集](docs/tour/canvas.jpg)](docs/tour/canvas.jpg)

[![脚本、リメイク、差し替えスタジオ](docs/tour/studios.jpg)](docs/tour/studios.jpg)

## クイックスタート

デスクトップ版なら Node.js やデータベースのインストールは不要です。素材の取り込みやノードの整理には API キーも必要ありません。 [生成用モデルの設定](docs/user-manual.md#configuration)

- **macOS**：`sig-dream-*-mac-arm64.dmg`（Apple Silicon）/ `sig-dream-*-mac-x64.dmg`（Intel）
- **Windows**：`sig-dream-*-win-x64-setup.exe` / `sig-dream-*-win-x64.zip`
- **Linux**：`sig-dream-*-linux-x64.AppImage` / `.deb`

[インストール手順](docs/user-manual.md#installation)

<details>
<summary><b>Web ポータブル版 · Node.js 20+</b></summary>

Releases から `sig-dream-*-web-portable.zip` をダウンロードして展開し、起動スクリプト（`启动-macOS.command` / `启动-Windows.bat` / `./start.sh`）を実行してください。

</details>

<details>
<summary><b>Docker Compose</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm run access:init
docker compose up -d
```

http://localhost:3000 を開き、`.env` のパスワードでログインします。`.env` は公開しないでください。

</details>

<details>
<summary><b>ソースから起動 · Node.js 22+ 推奨</b></summary>

```bash
git clone https://github.com/ChenShuo2004/sig-dream.git
cd sig-dream
npm install
npm run dev
```

</details>

## 最初のカット

1. 新しいキャンバスにキャラクター画像をドロップし、参照画像に対応した画像生成ノードにつなぎます。
2. 「髪型と服装はそのまま。夕暮れの書店で、本棚の前に横向きに立つ。窓からの光が本の背を照らす」と入力し、構図と人物を確認します。
3. 選んだ画像を動画生成ノードにつなぎ、「カメラがゆっくり寄る。人物が本を一冊抜き取り、下を向いて開く。ワンカットで」と指示します。
4. 動画をダウンロードし、 [プロジェクトを ZIP で保存します](docs/user-manual.md#backup)。

> プロジェクトは標準で端末に保存されます。外部モデルの利用時はプロンプトや必要な素材が提供元に送信され、料金が発生する場合があります。

## エージェント連携

起動したまま **Agent → 接続** でクライアント用の MCP 設定をコピーします。ツールを更新し、`infinite-canvas` が表示されたら次の指示で確認します。

> 現在のキャンバスを読み取り、プロジェクト ID、ノード総数、種類別の件数を教えてください。編集や生成の実行はしないでください。

Codex · Claude · Cursor · Grok Build · OpenCode · Antigravity · Muse Code · Pi — [接続ガイド](docs/agent-connections.md)

## スポンサー

<table>
  <tr>
    <td width="220" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/sig-dream">
        <img src="docs/sponsors/mozhenzhen.jpg" width="200" alt="模真真 AI 価格比較・モデル検証プラットフォーム">
      </a>
    </td>
    <td valign="middle">
      <b>AI を賢く選ぶ｜模真真（Mozhenzhen）</b><br>
      無料の AI 価格比較・モデル検証プラットフォーム：<b>2,000+ モデル · 35万+ チャネル</b>の公式プラン・従量 API・パッケージ価格を横断比較し、<b>5,000+ リレーサイト · 10万件のレポート</b>で真偽や実ユーザー評判を確認できます。さらに <b>1,200+ 販売者 · 2万+ 商品</b>のアカウント/チャージ案内や毎日の無料枠情報も掲載。AI サービス自体は販売せず、データのみで順位付けしています。<br><br>
      👉 <a href="https://mozhenzhen.com/go/sig-dream">sig-dream 専用リンクから模真真を見る</a>（購入前に価格・真偽・評判をチェック）
    </td>
  </tr>
</table>

## 主な機能

[ホーム](docs/screenshots/home-overview-light.jpg) · [スキル](docs/screenshots/skills-center-dark.jpg) · [比較ガイド](https://aiyouwendu.com/ja/guides/sig-dream-vs-comfyui-vs-invokeai/)

<a href="docs/demos/02-infinite-canvas.mp4">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/canvas-edit.png" />
    <img src="docs/screenshots/canvas-edit-light.jpg" alt="キャンバスで参照画像を編集" width="100%" />
  </picture>
</a>

- **無限キャンバス（`/canvas`）**：画像・動画・テキストノードの接続、グループ参照、マスク編集、Canvas Agent 連携。
- **3 つのスタジオ（`/studio/*`）**：脚本スタジオ（キャラ・背景・絵コンテ一括生成）、リメイクスタジオ、差し替えスタジオ。
- **34+ 内蔵 Skill センター & ローカルアセット（`/skills`・`/assets`）**：動画制作ワークフロー・解剖学/絵コンテ技法・18 の動画/3D エンジン Skill を `.agents/skills/` に標準搭載。
- **内蔵ローカル CORS プロキシ（[`server/proxy.mjs`](server/proxy.mjs)）**：OpenAI 互換 / Gemini / DeepSeek / 火山エンジン（Seedance 2.0） / RunningHub などを追加バックエンドなしで利用可能。

## エンタープライズ版（クローズドソース）

本リポジトリは個人・ローカル利用向けの MIT オープンソース版です。チーム向け LAN NAS アセットライブラリ、権限管理・監査ログ、音声クローン/カバー制作スタジオなどは商用エンタープライズ版（非公開ソース）の機能となります。詳細は [README.en.md](README.en.md) または [@ChenshuoAI](https://x.com/ChenshuoAI) をご確認ください。

## ライセンス

[basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas)（MIT License）をベースに開発しています。元ライセンスは [LICENSE.upstream-infinite-canvas](LICENSE.upstream-infinite-canvas) に保持し、本プロジェクトは [MIT License](LICENSE) で公開しています。
