export interface JobPosting {
  title: string;
  url: string;
  rewardText: string;
  deadlineText: string;
  category: string;
  descriptionText: string;
  scrapedAt: string;
}

export type Verdict = "yes" | "no" | "maybe";

export interface FeasibilityVerdict {
  verdict: Verdict;
  reason: string;
  approach: string;
}
