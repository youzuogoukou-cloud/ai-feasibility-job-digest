import { loadSettings } from "../config/settings.js";
import { Logger } from "../config/logger.js";
import { loadContext, isSessionValid, SessionExpiredError } from "../auth/crowdworksSession.js";
import { scrapeRecommendedJobs } from "../scraper/crowdworksScraper.js";
import { ensureGeminiAvailable, judgeJobs } from "../judge/feasibilityJudge.js";
import { formatApproach } from "../mailer/gmailSender.js";

async function main(): Promise<void> {
  const settings = loadSettings();
  const logger = new Logger(settings.logsDir);

  await ensureGeminiAvailable(settings);

  const { browser, context } = await loadContext(settings.crowdworksStorageStatePath, true);

  try {
    const checkPage = await context.newPage();
    const valid = await isSessionValid(checkPage);
    await checkPage.close();
    if (!valid) throw new SessionExpiredError();

    const { jobs, pageLooksValid } = await scrapeRecommendedJobs(
      context,
      settings.crowdworksRecommendedUrl,
      settings.maxJobsPerRun,
      logger,
    );

    if (!pageLooksValid) throw new SessionExpiredError();

    console.log(`\n取得した求人数: ${jobs.length}\n`);

    const judged = await judgeJobs(settings, jobs, (job, err) => {
      logger.warn(`求人「${job.title}」の判定に失敗: ${(err as Error).message}`);
    });

    for (const { job, verdict } of judged) {
      console.log(`[${verdict.verdict}] ${job.title}`);
      console.log(`  URL: ${job.url}`);
      console.log(`  理由: ${verdict.reason}`);
      console.log(formatApproach(verdict.approach).replace(/^   /, "  "));
      console.log("");
    }

    const feasible = judged.filter((j) => j.verdict.verdict === "yes");
    console.log(`\n=== ダイジェスト本文プレビュー (yes: ${feasible.length}件) ===\n`);
    if (feasible.length === 0) {
      console.log("本日は該当求人なし。");
    } else {
      feasible.forEach(({ job, verdict }, i) => {
        console.log(
          [
            `${i + 1}. ${job.title}`,
            `   URL: ${job.url}`,
            `   理由: ${verdict.reason}`,
            formatApproach(verdict.approach),
            "",
          ].join("\n"),
        );
      });
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("dry-runに失敗しました:", err);
  process.exit(1);
});
