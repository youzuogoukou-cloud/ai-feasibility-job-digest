import "dotenv/config";
import path from "node:path";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalEnv(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export interface Settings {
  geminiApiKey: string;
  geminiModel: string;

  gmailClientSecretPath: string;
  gmailTokenPath: string;
  gmailSenderAddress: string;
  gmailRecipientAddress: string;

  crowdworksStorageStatePath: string;
  crowdworksRecommendedUrl: string;

  maxJobsPerRun: number;
  logLevel: string;

  projectRoot: string;
  logsDir: string;
}

export function loadSettings(): Settings {
  const projectRoot = process.cwd();
  return {
    geminiApiKey: requireEnv("GEMINI_API_KEY"),
    geminiModel: optionalEnv("GEMINI_MODEL", "gemini-2.5-flash"),

    gmailClientSecretPath: optionalEnv(
      "GMAIL_CLIENT_SECRET_PATH",
      "secrets/gmail_client_secret.json",
    ),
    gmailTokenPath: optionalEnv("GMAIL_TOKEN_PATH", "secrets/gmail_token.json"),
    gmailSenderAddress: requireEnv("GMAIL_SENDER_ADDRESS"),
    gmailRecipientAddress: requireEnv("GMAIL_RECIPIENT_ADDRESS"),

    crowdworksStorageStatePath: optionalEnv(
      "CROWDWORKS_STORAGE_STATE_PATH",
      "secrets/crowdworks_storage_state.json",
    ),
    crowdworksRecommendedUrl: requireEnv("CROWDWORKS_RECOMMENDED_URL"),

    maxJobsPerRun: Number(optionalEnv("MAX_JOBS_PER_RUN", "50")),
    logLevel: optionalEnv("LOG_LEVEL", "INFO"),

    projectRoot,
    logsDir: path.join(projectRoot, "logs"),
  };
}
