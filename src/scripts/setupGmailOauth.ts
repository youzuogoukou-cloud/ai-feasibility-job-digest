import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { google } from "googleapis";
import { loadSettings } from "../config/settings.js";
import { loadOAuthClient, SCOPES } from "../auth/gmailOauth.js";

async function main(): Promise<void> {
  const settings = loadSettings();

  if (!fs.existsSync(settings.gmailClientSecretPath)) {
    console.log(`
Gmail APIのOAuthクライアントシークレットが見つかりません: ${settings.gmailClientSecretPath}

【事前準備の手順】
1. https://console.cloud.google.com/ にアクセスし、メール送信に使うGoogleアカウントでログイン。
2. 新しいプロジェクトを作成(任意の名前、例: "ai-feasibility-job-digest")。
3. 左メニュー「APIとサービス」→「ライブラリ」から「Gmail API」を検索し、有効化する。
4. 「APIとサービス」→「認証情報」→「認証情報を作成」→「OAuthクライアントID」を選択。
5. アプリケーションの種類は「デスクトップアプリ」を選択し、作成する。
6. 作成されたクライアントIDのJSONをダウンロードし、以下のパスに保存する:
   ${path.resolve(settings.gmailClientSecretPath)}
7. 保存後、再度 npm run setup:gmail を実行してください。
`);
    process.exit(1);
  }

  const redirectUri = "http://localhost:53682/oauth2callback";
  const client = loadOAuthClient(settings, redirectUri);

  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });

  console.log("\n以下のURLをブラウザで開き、送信元として使うGoogleアカウントで認証・許可してください:\n");
  console.log(authUrl);
  console.log("\n認証後、リダイレクトされたURLのcode=以降の値を受け取るためローカルサーバーを起動して待機します...\n");
  console.log(
    "注意: Google Cloud Consoleの「承認済みのリダイレクトURI」に上記のredirectUriを追加登録してください:",
  );
  console.log(`  ${redirectUri}\n`);

  const code = await waitForAuthCode(redirectUri);

  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  fs.mkdirSync(path.dirname(settings.gmailTokenPath), { recursive: true });
  fs.writeFileSync(settings.gmailTokenPath, JSON.stringify(tokens, null, 2), "utf-8");

  console.log(`トークンを保存しました: ${settings.gmailTokenPath}`);

  // Sanity check: confirm we can call the Gmail API with this token.
  const gmail = google.gmail({ version: "v1", auth: client });
  const profile = await gmail.users.getProfile({ userId: "me" });
  console.log(`Gmail APIへの接続を確認しました。送信元アドレス: ${profile.data.emailAddress}`);
}

function waitForAuthCode(redirectUri: string): Promise<string> {
  const url = new URL(redirectUri);
  const port = Number(url.port || 80);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "", `http://localhost:${port}`);
      const code = reqUrl.searchParams.get("code");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      if (code) {
        res.end("認証が完了しました。このタブを閉じてください。");
        server.close();
        resolve(code);
      } else {
        res.end("認証コードが見つかりませんでした。");
      }
    });
    server.on("error", reject);
    server.listen(port, () => {
      console.log(`ローカルサーバー待機中: ${redirectUri}`);
    });
  });
}

main().catch((err) => {
  console.error("Gmail OAuthセットアップに失敗しました:", err);
  process.exit(1);
});
