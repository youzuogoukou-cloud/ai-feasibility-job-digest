# AI Feasibility Job Digest

求人サイトの一覧から求人情報を取得し、「AIエージェント(Claude等)が人間の代わりに最初から最後まで
自律的に遂行できる仕事かどうか」をLLM(Gemini API)に判定させ、該当する求人だけをGmail経由でメール
通知するツールです。GitHub Actions上で毎朝定時に自動実行することで、ローカルPCを起動していなくても
動作します。

このリポジトリではサンプル実装としてクラウドソーシングサイト「CrowdWorks」の求人一覧を対象にしていますが、
スクレイピング対象のサイトを差し替えれば同じ仕組みをそのまま流用できます。

## 構成

```
求人サイト(例: CrowdWorks)
   ↓ Playwrightでスクレイピング
求人一覧(JSON)
   ↓ 複数件をまとめて1リクエストにバッチ化
Gemini API(無料枠)で feasibility 判定
   ↓ "yes" のみ抽出
Gmail APIでダイジェストメール送信
```

- **スクレイピング**: `src/scraper/crowdworksScraper.ts` — 対象ページに埋め込まれたJSONデータを直接読み取る方式。
  サイトのDOM構造に依存しないので壊れにくい
- **AI判定**: `src/judge/feasibilityJudge.ts` — 複数求人をまとめて1回のAPI呼び出しで判定する「バッチ判定」方式。
  Gemini無料枠は実測で**1プロジェクトあたり1日20リクエスト**しかないため、件数分のリクエストを送る素朴な実装では
  すぐに枯渇する。バッチ化により50件→最大5リクエストに圧縮し、429(リトライ付き)・503(サーバー過負荷)にも対応。
  各求人について判定理由(`reason`)とAIエージェントが遂行する際の手順概要(`approach`)の両方を生成させ、
  メール本文・dry-run出力に表示する
- **判定条件のカスタマイズ**: `config/judge-rules.txt` に自由記述で追加条件を書くと、コードを変更せずに判定基準を
  追加できる(例:「Windows専用の開発環境構築が前提の案件はno判定にする」)。書いた内容はGeminiへの判定プロンプトに
  最優先ルールとして注入される(`#`始まりの行はコメント扱いで無視)
- **通知**: `src/mailer/gmailSender.ts` — Gmail APIのOAuth2でメール送信
- **スケジューリング**: `.github/workflows/digest.yml` — GitHub Actionsのcronで毎朝自動実行。PCの起動状態に依存しない

## ローカルでのセットアップ

1. 依存パッケージをインストール: `npm install` / `npx playwright install chromium`
2. [Google AI Studio](https://aistudio.google.com/) でGemini APIキーを取得(無料・クレジットカード不要)し、
   `.env` の `GEMINI_API_KEY` に設定する(`.env.example` を `.env` にコピーして編集)
3. `.env` の `CROWDWORKS_RECOMMENDED_URL` を、対象サイトの実際の求人一覧URLに変更する
4. 対象サイトのログインセッションを保存する(初回のみ、手動ログイン):
   ```
   npm run setup:session
   ```
5. Gmail APIのOAuth設定(初回のみ。手順はコマンド実行時にコンソールへ詳しく表示される):
   ```
   npm run setup:gmail
   ```
6. ドライラン(メール送信せず判定結果だけ確認):
   ```
   npm run dry-run
   ```
7. 本番実行:
   ```
   npm start
   ```

## GitHub Actionsでの自動実行

`.github/workflows/digest.yml` が毎朝定時(デフォルトはJST 7:00 = UTC 22:00)に自動実行するワークフローです。

1. GitHubにリポジトリを作成し、このプロジェクトをpushする
2. リポジトリの Settings → Secrets and variables → Actions で以下のSecretsを登録する

   | Secret名 | 値 |
   |---|---|
   | `GEMINI_API_KEY` | Google AI Studioで取得したAPIキー |
   | `GMAIL_SENDER_ADDRESS` | 送信元Gmailアドレス |
   | `GMAIL_RECIPIENT_ADDRESS` | 通知を受け取るアドレス |
   | `CROWDWORKS_RECOMMENDED_URL` | `.env`と同じ求人一覧URL |
   | `GMAIL_CLIENT_SECRET_B64` | `secrets/gmail_client_secret.json` をBase64化した文字列 |
   | `GMAIL_TOKEN_B64` | `secrets/gmail_token.json` をBase64化した文字列 |
   | `CROWDWORKS_STORAGE_STATE_B64` | `secrets/crowdworks_storage_state.json` をBase64化した文字列 |

   Base64化はPowerShellで以下のように行う:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("secrets/gmail_client_secret.json")) | Set-Clipboard
   ```
   (クリップボードにコピーされるので、そのままSecretの値に貼り付ける。`gmail_token.json` / `crowdworks_storage_state.json` も同様)

3. リポジトリのActionsタブから `CrowdWorks Job Digest` を選び、`Run workflow` で手動実行して動作確認する

### ログインセッションが切れた場合

`crowdworks_storage_state.json` のログインセッションは無期限ではない。`SessionExpiredError` のアラートメールが
届いたら、ローカルで `npm run setup:session` を再実行し、上記の手順で `CROWDWORKS_STORAGE_STATE_B64` Secretを
更新する。

## 別の求人サイトに対応させる場合

`src/scraper/crowdworksScraper.ts` を、対象サイトのHTML構造に合わせて書き換えるだけで他サイトにも応用できます。
判定ロジック(`feasibilityJudge.ts`)やメール送信・スケジューリングの仕組みはサイトに依存しないため変更不要です。

## 注意

- `secrets/` `.env` `logs/` はgitignore対象。実行に使うログイン情報やAPIキーは絶対にコミットしないこと
- Gemini API無料枠は実測で**1日20リクエスト(プロジェクト単位)**しかない。バッチ判定で対応しているが、同日中に
  ローカルとGitHub Actionsの両方で何度もテスト実行すると枠を使い切るので注意
