import type { AlertChannel, AlertMessage } from "@edgeboard/core";
import type { Config } from "../config.js";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface Sender {
  send(destination: string, msg: AlertMessage): Promise<void>;
}

export class SendError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

async function check(res: Awaited<ReturnType<FetchLike>>, what: string): Promise<void> {
  if (res.ok) return;
  const body = (await res.text().catch(() => "")).slice(0, 200);
  // 429 and 5xx are worth retrying; 4xx (bad address, revoked webhook) are not.
  throw new SendError(`${what} HTTP ${res.status}: ${body}`, res.status === 429 || res.status >= 500);
}

const DISCORD_WEBHOOK = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

/** Channel senders. Each only talks to its provider's fixed host (the Discord URL is re-validated here, not trusted). */
export function buildSenders(cfg: Config, fetchFn: FetchLike = fetch as unknown as FetchLike): Partial<Record<AlertChannel, Sender>> {
  const out: Partial<Record<AlertChannel, Sender>> = {};
  if (cfg.RESEND_API_KEY) {
    out.email = {
      async send(to, msg) {
        const res = await fetchFn("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${cfg.RESEND_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ from: cfg.ALERT_FROM_EMAIL, to: [to], subject: msg.subject, text: msg.text }),
        });
        await check(res, "resend");
      },
    };
  }
  if (cfg.TELEGRAM_BOT_TOKEN) {
    out.telegram = {
      async send(chatId, msg) {
        if (!/^-?\d{3,20}$/.test(chatId)) throw new SendError("invalid telegram chat id", false);
        const res = await fetchFn(`https://api.telegram.org/bot${cfg.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: msg.text, disable_web_page_preview: true }),
        });
        await check(res, "telegram");
      },
    };
  }
  out.discord = {
    async send(url, msg) {
      if (!DISCORD_WEBHOOK.test(url)) throw new SendError("invalid discord webhook url", false);
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: msg.text.slice(0, 1900), allowed_mentions: { parse: [] } }),
      });
      await check(res, "discord");
    },
  };
  if (cfg.TWILIO_ACCOUNT_SID && cfg.TWILIO_AUTH_TOKEN && cfg.TWILIO_FROM_NUMBER) {
    const sid = cfg.TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${cfg.TWILIO_AUTH_TOKEN}`).toString("base64");
    out.sms = {
      async send(to, msg) {
        if (!/^\+[1-9]\d{6,14}$/.test(to)) throw new SendError("invalid phone number", false);
        const res = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
          method: "POST",
          headers: { authorization: `Basic ${auth}`, "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ To: to, From: cfg.TWILIO_FROM_NUMBER!, Body: msg.short }).toString(),
        });
        await check(res, "twilio");
      },
    };
  }
  return out;
}

/** Demo / dry-run: record what would be sent without any network call. */
export function logSenders(log: (line: string) => void): Record<AlertChannel, Sender> {
  const s = (ch: AlertChannel): Sender => ({ send: async (dest, msg) => log(`[dry-run ${ch} → ${dest.slice(0, 4)}…] ${msg.subject}`) });
  return { email: s("email"), telegram: s("telegram"), discord: s("discord"), sms: s("sms") };
}
