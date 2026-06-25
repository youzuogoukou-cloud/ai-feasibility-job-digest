import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { loadSettings } from "../config/settings.js";

async function main(): Promise<void> {
  const settings = loadSettings();

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("https://crowdworks.jp/login", { waitUntil: "domcontentloaded" });

  console.log("\nブラウザでクラウドワークスに手動でログインしてください。");
  console.log("(CAPTCHA等が出る場合も手動で解決してください)");
  console.log("ログイン完了後、ダッシュボード/マイページが表示されたらここに戻ってEnterキーを押してください。\n");

  const rl = readline.createInterface({ input: stdin, output: stdout });
  await rl.question("ログイン完了後にEnterを押してください... ");
  rl.close();

  const outDir = path.dirname(settings.crowdworksStorageStatePath);
  fs.mkdirSync(outDir, { recursive: true });
  await context.storageState({ path: settings.crowdworksStorageStatePath });

  console.log(`セッションを保存しました: ${settings.crowdworksStorageStatePath}`);

  await browser.close();
}

main().catch((err) => {
  console.error("セットアップに失敗しました:", err);
  process.exit(1);
});
