import { loadSettings } from "./config/settings.js";
import { Logger } from "./config/logger.js";
import { loadContext, isSessionValid, saveStorageState, SessionExpiredError } from "./auth/crowdworksSession.js";
import { getGmailService } from "./auth/gmailOauth.js";
import { scrapeRecommendedJobs } from "./scraper/crowdworksScraper.js";
import { ensureGeminiAvailable, judgeJobs } from "./judge/feasibilityJudge.js";
import { sendAlertEmail, sendDigestEmail } from "./mailer/gmailSender.js";

async function main(): Promise<void> {
  const settings = loadSettings();
  const logger = new Logger(settings.logsDir);

  let gmail;
  try {
    gmail = getGmailService(settings);
  } catch (err) {
    logger.critical(`Gmail未設定のため終了: ${(err as Error).message}`);
    process.exit(1);
  }

  try {
    await ensureGeminiAvailable(settings);
  } catch (err) {
    logger.critical((err as Error).message);
    await sendAlertEmail(gmail, settings, (err as Error).message).catch((mailErr) =>
      logger.critical(`アラートメール送信にも失敗: ${(mailErr as Error).message}`),
    );
    process.exit(1);
  }

  let crowdworks;
  try {
    crowdworks = await loadContext(settings.crowdworksStorageStatePath, true);
  } catch (err) {
    logger.critical(`クラウドワークスセッション読込失敗: ${(err as Error).message}`);
    await sendAlertEmail(gmail, settings, (err as Error).message).catch((mailErr) =>
      logger.critical(`アラートメール送信にも失敗: ${(mailErr as Error).message}`),
    );
    process.exit(1);
  }

  const { browser, context } = crowdworks;

  try {
    const checkPage = await context.newPage();
    const valid = await isSessionValid(checkPage);
    await checkPage.close();

    if (!valid) {
      throw new SessionExpiredError();
    }

    logger.info("セッションは有効です。求人一覧を取得します。");

    const { jobs, pageLooksValid } = await scrapeRecommendedJobs(
      context,
      settings.crowdworksRecommendedUrl,
      settings.maxJobsPerRun,
      logger,
    );

    if (!pageLooksValid) {
      throw new SessionExpiredError("おすすめ一覧ページへのアクセス時にログイン画面へリダイレクトされました");
    }

    logger.info(`求人 ${jobs.length} 件を取得しました。`);

    const judged = await judgeJobs(settings, jobs, (job, err) => {
      logger.warn(`求人「${job.title}」の判定に失敗: ${(err as Error).message}`);
    });

    const feasible = judged.filter((j) => j.verdict.verdict === "yes");
    logger.info(
      `判定結果: yes=${feasible.length} / no=${judged.filter((j) => j.verdict.verdict === "no").length} / maybe=${judged.filter((j) => j.verdict.verdict === "maybe").length}`,
    );

    await sendDigestEmail(gmail, settings, feasible);
    logger.info("ダイジェストメールを送信しました。");

    await saveStorageState(context, settings.crowdworksStorageStatePath);
    logger.info("セッションを再保存しました。");
  } catch (err) {
    logger.critical(`実行中にエラー: ${(err as Error).message}`);
    try {
      await sendAlertEmail(gmail, settings, (err as Error).message);
    } catch (mailErr) {
      logger.critical(`アラートメール送信にも失敗: ${(mailErr as Error).message}`);
    }
    await browser.close();
    process.exit(1);
  }

  await browser.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("予期しないエラー:", err);
  process.exit(1);
});
