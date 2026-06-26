import type { Settings } from "../config/settings.js";
import type { FeasibilityVerdict, JobPosting, Verdict } from "../types.js";

function buildSystemPrompt(extraRules: string): string {
  const extraRulesSection = extraRules
    ? `\nユーザーが追加した判定条件(他のどのルールよりも優先して適用してください):\n${extraRules}\n`
    : "";

  return `あなたはクラウドソーシングサービスの求人を判定するアシスタントです。
渡された複数の求人(タイトル・カテゴリ・説明文)それぞれについて、AIエージェント(Claude等)が人間の代わりに
最初から最後まで自律的に遂行できる仕事かどうかを判定してください。

実現可能とみなす例:
- 記事作成・コラム執筆・リライトなどのライティング業務
- 業務改善のためのWebアプリ・社内システムの設計・開発
- データ整理・分析スクリプトの作成、簡単な自動化ツールの開発

実現不可能とみなす例:
- 電話対応・対面での打ち合わせが必須の業務
- 発注者独自の社内システムへのログインなど、AIが持ちえない認証情報が必要な業務
- 人間の美的判断やポートフォリオが求められるデザイン業務
- 士業や法律・会計などの専門資格が必要な業務
- 物理的な作業や現地訪問が必要な業務
${extraRulesSection}
理由(reason)を書く際の注意:
- 「システム開発案件でAIが自律的に遂行可能」のような一般論・テンプレ的な理由は禁止です。
- 必ずその求人の説明文に書かれている具体的な業務内容(例: 何を作るか、どの技術を使うか、納品形式は何か)を引用または要約し、それがなぜ実現可能/不可能なのかを根拠として示してください。
- 説明文が曖昧で具体的な業務内容が読み取れない場合は、それ自体を理由として明記し(例: 「業務範囲・技術詳細が不明で判断材料が不足」)、verdictは"maybe"にしてください。安易に"yes"にしないこと。

進め方(approach)を書く際の注意:
- verdictが"yes"または"maybe"の場合のみ記入してください。"no"の場合は空文字("")にしてください。
- 「AIエージェントがこの求人をどういう手順で遂行するか」を、その求人固有の内容に基づいて2〜3ステップで要約してください。
- 各ステップは改行(\\n)で区切り、「1. xxx」「2. yyy」「3. zzz」のように1行ずつ独立させてください。1行に複数ステップを詰め込まないこと。
- 抽象的な「設計・開発・納品」のような一般論ではなく、その求人の説明文から読み取れる固有の作業内容(使用技術、納品形式、確認すべき制約など)を反映してください。

入力は次の形式のJSON配列です: [{"index": 0, "title": "...", "category": "...", "description": "..."}, ...]

必ず次のJSON配列形式のみで回答し、他の文章は一切出力しないでください。入力された求人すべてについて、indexを揺らさず1件ずつ判定を返してください:
[{"index": 0, "verdict": "yes"または"no"または"maybe", "reason": "200文字以内の日本語の理由(具体的な業務内容に言及すること)", "approach": "ステップごとに\\nで区切った進め方(verdictがnoなら空文字)"}, ...]`;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

const BATCH_SIZE = 10;

function buildBatchContent(jobs: JobPosting[]): string {
  const items = jobs.map((job, index) => ({
    index,
    title: job.title,
    category: job.category,
    description: job.descriptionText,
  }));
  return JSON.stringify(items);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(body: string): number | null {
  const match = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return match ? Math.ceil(Number(match[1]) * 1000) : null;
}

const MAX_RETRIES = 5;

// Free tier allows 5 requests/minute; space out calls so we don't immediately hit 429s.
const MIN_INTERVAL_MS = 13_000;
let nextAvailableAt = 0;

async function throttle(): Promise<void> {
  const waitMs = nextAvailableAt - Date.now();
  nextAvailableAt = Math.max(nextAvailableAt, Date.now()) + MIN_INTERVAL_MS;
  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

async function callGeminiBatch(
  settings: Settings,
  jobs: JobPosting[],
): Promise<FeasibilityVerdict[]> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${settings.geminiModel}:generateContent?key=${settings.geminiApiKey}`;

  await throttle();

  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(settings.judgeExtraRules) }] },
        contents: [{ role: "user", parts: [{ text: buildBatchContent(jobs) }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });

    if (response.status === 429 && attempt < MAX_RETRIES) {
      const body = await response.text();
      const retryDelayMs = parseRetryDelayMs(body) ?? 15_000;
      lastError = new Error(`Gemini API returned 429: ${body}`);
      await sleep(retryDelayMs);
      continue;
    }

    if (!response.ok) {
      throw new Error(`Gemini API returned ${response.status}: ${await response.text()}`);
    }

    const data = (await response.json()) as GeminiResponse;
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!content) {
      throw new Error("Gemini response had no content");
    }

    const parsed = JSON.parse(content) as Array<{
      index: number;
      verdict: Verdict;
      reason: string;
      approach?: string;
    }>;

    const verdicts: FeasibilityVerdict[] = jobs.map(() => ({
      verdict: "maybe" as Verdict,
      reason: "judging failed: response missing this job's verdict",
      approach: "",
    }));
    for (const item of parsed) {
      if (
        typeof item.index !== "number" ||
        item.index < 0 ||
        item.index >= jobs.length ||
        !["yes", "no", "maybe"].includes(item.verdict)
      ) {
        continue;
      }
      verdicts[item.index] = {
        verdict: item.verdict,
        reason: (item.reason ?? "").slice(0, 200),
        approach: (item.approach ?? "").slice(0, 300),
      };
    }

    return verdicts;
  }

  throw lastError ?? new Error("Gemini API request failed after retries");
}

export async function ensureGeminiAvailable(settings: Settings): Promise<void> {
  if (!settings.geminiApiKey) {
    throw new Error("GEMINI_API_KEYが設定されていません。");
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${settings.geminiModel}?key=${settings.geminiApiKey}`;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Gemini APIが${response.status}を返しました: ${await response.text()}`);
    }
  } catch (err) {
    throw new Error(`Gemini APIに接続できません: ${(err as Error).message}`);
  }
}

export async function judgeJobs(
  settings: Settings,
  jobs: JobPosting[],
  onJobFailure: (job: JobPosting, error: unknown) => void,
): Promise<Array<{ job: JobPosting; verdict: FeasibilityVerdict }>> {
  const results: Array<{ job: JobPosting; verdict: FeasibilityVerdict }> = [];

  for (let start = 0; start < jobs.length; start += BATCH_SIZE) {
    const batch = jobs.slice(start, start + BATCH_SIZE);
    try {
      const verdicts = await callGeminiBatch(settings, batch);
      batch.forEach((job, i) => results.push({ job, verdict: verdicts[i] }));
    } catch (err) {
      batch.forEach((job) => {
        onJobFailure(job, err);
        results.push({
          job,
          verdict: {
            verdict: "maybe" as Verdict,
            reason: `judging failed: ${(err as Error).message}`.slice(0, 120),
            approach: "",
          },
        });
      });
    }
  }

  return results;
}
