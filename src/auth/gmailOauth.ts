import fs from "node:fs";
import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import type { gmail_v1 } from "googleapis";
import type { Settings } from "../config/settings.js";

const SCOPES = ["https://www.googleapis.com/auth/gmail.send"];

export class GmailNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GmailNotConfiguredError";
  }
}

interface ClientSecretFile {
  installed?: { client_id: string; client_secret: string; redirect_uris: string[] };
  web?: { client_id: string; client_secret: string; redirect_uris: string[] };
}

export function loadOAuthClient(settings: Settings, redirectUriOverride?: string): OAuth2Client {
  if (!fs.existsSync(settings.gmailClientSecretPath)) {
    throw new GmailNotConfiguredError(
      `Gmail client secret not found at ${settings.gmailClientSecretPath}. Run setup:gmail first.`,
    );
  }
  const raw = JSON.parse(
    fs.readFileSync(settings.gmailClientSecretPath, "utf-8"),
  ) as ClientSecretFile;
  const creds = raw.installed ?? raw.web;
  if (!creds) {
    throw new GmailNotConfiguredError("Invalid Gmail client secret file format.");
  }
  const client = new google.auth.OAuth2(
    creds.client_id,
    creds.client_secret,
    redirectUriOverride ?? creds.redirect_uris[0],
  );
  return client;
}

export function getGmailService(settings: Settings): gmail_v1.Gmail {
  if (!fs.existsSync(settings.gmailTokenPath)) {
    throw new GmailNotConfiguredError(
      `No Gmail token found at ${settings.gmailTokenPath}. Run setup:gmail first.`,
    );
  }
  const client = loadOAuthClient(settings);
  const token = JSON.parse(fs.readFileSync(settings.gmailTokenPath, "utf-8"));
  client.setCredentials(token);

  client.on("tokens", (newTokens) => {
    const merged = { ...token, ...newTokens };
    fs.writeFileSync(settings.gmailTokenPath, JSON.stringify(merged, null, 2), "utf-8");
  });

  return google.gmail({ version: "v1", auth: client });
}

export { SCOPES };
