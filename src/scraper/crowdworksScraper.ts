import type { BrowserContext } from "playwright";
import type { JobPosting } from "../types.js";
import type { Logger } from "../config/logger.js";

/**
 * CrowdWorks renders the recommended job list client-side with Vue, but the
 * full search result (including reward, deadline, category) is embedded as
 * JSON in the `data` attribute of `#vue-container` before any client-side
 * rendering happens. Reading that JSON directly is far more stable than
 * guessing at generated CSS class names.
 */
interface RawJobOffer {
  job_offer: {
    id: number;
    title: string;
    description_digest: string;
    category_id: number;
    expired_on: string | null;
  };
  payment?: {
    fixed_price_payment?: { min_budget: number | null; max_budget: number | null };
    hourly_payment?: { min_hourly_rate: number | null; max_hourly_rate: number | null };
  };
}

interface VueContainerData {
  searchResult?: { job_offers?: RawJobOffer[] };
}

export interface ScrapeResult {
  jobs: JobPosting[];
  pageLooksValid: boolean;
}

export async function scrapeRecommendedJobs(
  context: BrowserContext,
  recommendedUrl: string,
  maxJobs: number,
  logger: Logger,
): Promise<ScrapeResult> {
  const page = await context.newPage();
  await page.goto(recommendedUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });

  const pageLooksValid = !page.url().includes("/login");
  if (!pageLooksValid) {
    await page.close();
    return { jobs: [], pageLooksValid: false };
  }

  const raw = await page.locator("#vue-container").getAttribute("data");
  await page.close();

  if (!raw) {
    logger.warn("#vue-container の data 属性が見つかりませんでした。ページ構造が変わった可能性があります。");
    return { jobs: [], pageLooksValid: true };
  }

  let data: VueContainerData;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    logger.warn(`vue-container のJSON解析に失敗しました: ${(err as Error).message}`);
    return { jobs: [], pageLooksValid: true };
  }

  const offers = data.searchResult?.job_offers ?? [];
  const jobs: JobPosting[] = offers.slice(0, maxJobs).map((offer) => {
    const { job_offer: jobOffer, payment } = offer;
    return {
      title: jobOffer.title,
      url: `https://crowdworks.jp/public/jobs/${jobOffer.id}`,
      rewardText: formatReward(payment),
      deadlineText: jobOffer.expired_on ?? "",
      category: String(jobOffer.category_id),
      descriptionText: jobOffer.description_digest ?? "",
      scrapedAt: new Date().toISOString(),
    };
  });

  return { jobs, pageLooksValid: true };
}

function formatReward(payment: RawJobOffer["payment"]): string {
  if (payment?.fixed_price_payment) {
    const { min_budget, max_budget } = payment.fixed_price_payment;
    if (min_budget && max_budget) return `${min_budget}円〜${max_budget}円`;
    if (min_budget) return `${min_budget}円〜`;
    if (max_budget) return `〜${max_budget}円`;
  }
  if (payment?.hourly_payment) {
    const { min_hourly_rate, max_hourly_rate } = payment.hourly_payment;
    if (min_hourly_rate && max_hourly_rate) return `時給${min_hourly_rate}円〜${max_hourly_rate}円`;
    if (min_hourly_rate) return `時給${min_hourly_rate}円〜`;
    if (max_hourly_rate) return `時給〜${max_hourly_rate}円`;
  }
  return "";
}
