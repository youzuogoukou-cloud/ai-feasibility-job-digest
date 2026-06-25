import fs from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

export class SessionExpiredError extends Error {
  constructor(message = "CrowdWorks session is missing or expired") {
    super(message);
    this.name = "SessionExpiredError";
  }
}

export interface CrowdworksContext {
  browser: Browser;
  context: BrowserContext;
}

export async function loadContext(
  storageStatePath: string,
  headless = true,
): Promise<CrowdworksContext> {
  if (!fs.existsSync(storageStatePath)) {
    throw new SessionExpiredError(
      `No saved session found at ${storageStatePath}. Run setup:session first.`,
    );
  }

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({ storageState: storageStatePath });
  return { browser, context };
}

/**
 * CrowdWorks redirects logged-out visitors to /login when hitting a
 * members-only page, so checking the final URL after navigation is a
 * reliable signal without depending on fragile DOM text.
 */
export async function isSessionValid(page: Page): Promise<boolean> {
  await page.goto("https://crowdworks.jp/mypage", {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  return !page.url().includes("/login");
}

export async function saveStorageState(
  context: BrowserContext,
  storageStatePath: string,
): Promise<void> {
  await context.storageState({ path: storageStatePath });
}
