import type { gmail_v1 } from "googleapis";
import type { Settings } from "../config/settings.js";
import type { FeasibilityVerdict, JobPosting } from "../types.js";

export interface JudgedJob {
  job: JobPosting;
  verdict: FeasibilityVerdict;
}

export function formatApproach(approach: string): string {
  if (!approach) {
    return "   進め方: (なし)";
  }
  const steps = approach
    .split("\n")
    .map((step) => step.trim())
    .filter((step) => step.length > 0);
  return ["   進め方:", ...steps.map((step) => `     ${step}`)].join("\n");
}

function buildDigestBody(feasibleJobs: JudgedJob[]): string {
  if (feasibleJobs.length === 0) {
    return "本日は「あなたにおすすめ」一覧の中で、AIが実行可能と判定された求人はありませんでした。";
  }

  const lines = feasibleJobs.map(({ job, verdict }, i) => {
    return [
      `${i + 1}. ${job.title}`,
      `   URL: ${job.url}`,
      `   報酬: ${job.rewardText} / 締切: ${job.deadlineText}`,
      `   判定理由: ${verdict.reason}`,
      formatApproach(verdict.approach),
    ].join("\n");
  });

  return `本日AIが実行可能と判定した求人は ${feasibleJobs.length} 件です。\n\n${lines.join("\n\n")}`;
}

function encodeMessage(from: string, to: string, subject: string, body: string): string {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, "utf-8").toString("base64")}?=`;
  const message = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body, "utf-8").toString("base64"),
  ].join("\r\n");

  return Buffer.from(message)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function sendDigestEmail(
  gmail: gmail_v1.Gmail,
  settings: Settings,
  feasibleJobs: JudgedJob[],
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const subject =
    feasibleJobs.length > 0
      ? `[クラウドワークス求人] ${today} AI実行可能な求人 ${feasibleJobs.length}件`
      : `[クラウドワークス求人] ${today} 本日は該当求人なし`;

  const body = buildDigestBody(feasibleJobs);
  const raw = encodeMessage(
    settings.gmailSenderAddress,
    settings.gmailRecipientAddress,
    subject,
    body,
  );

  await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw },
  });
}

export async function sendAlertEmail(
  gmail: gmail_v1.Gmail,
  settings: Settings,
  reason: string,
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const subject = `[クラウドワークス求人] ${today} 実行エラー: 確認が必要です`;
  const body = `自動実行中にエラーが発生しました。\n\n理由: ${reason}\n\nログを確認し、必要であれば npm run setup:session を再実行してください。`;
  const raw = encodeMessage(
    settings.gmailSenderAddress,
    settings.gmailRecipientAddress,
    subject,
    body,
  );

  await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw },
  });
}
