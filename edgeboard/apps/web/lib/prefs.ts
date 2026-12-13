import { z } from "zod";
import { PLANS, SIGNAL_TYPES, type AlertChannel, type Plan } from "@edgeboard/core";

/** Validation for the alert-preferences form. Channels the plan lacks are dropped, not trusted from the client. */
export const PrefsSchema = z.object({
  timezone: z.string().min(1).max(64).refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "unknown time zone"),
  quietStart: z.union([z.literal(""), z.coerce.number().int().min(0).max(23)]),
  quietEnd: z.union([z.literal(""), z.coerce.number().int().min(0).max(23)]),
  minGapPts: z.coerce.number().min(0).max(100),
  minConfidencePct: z.coerce.number().min(0).max(100),
  watchlistOnly: z.boolean(),
  alertTypes: z.array(z.enum(SIGNAL_TYPES)),
  email: z.union([z.literal(""), z.email().max(254)]),
  telegram: z.union([z.literal(""), z.string().regex(/^-?\d{3,20}$/, "Telegram chat id is a number")]),
  discord: z.union([z.literal(""), z.url().regex(/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/, "must be a Discord webhook URL")]),
  sms: z.union([z.literal(""), z.string().regex(/^\+[1-9]\d{6,14}$/, "phone in E.164 format, e.g. +14155550100")]),
});

export function parsePrefsForm(form: FormData, plan: Plan) {
  const parsed = PrefsSchema.safeParse({
    timezone: form.get("timezone") ?? "UTC",
    quietStart: form.get("quietStart") ?? "",
    quietEnd: form.get("quietEnd") ?? "",
    minGapPts: form.get("minGapPts") ?? 5,
    minConfidencePct: form.get("minConfidencePct") ?? 50,
    watchlistOnly: form.get("watchlistOnly") === "on",
    alertTypes: form.getAll("alertTypes").map(String),
    email: form.get("email") ?? "",
    telegram: form.get("telegram") ?? "",
    discord: form.get("discord") ?? "",
    sms: form.get("sms") ?? "",
  });
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const d = parsed.data;
  const allowed = new Set<AlertChannel>(PLANS[plan].channels);
  const channels: Partial<Record<AlertChannel, string>> = {};
  for (const ch of ["email", "telegram", "discord", "sms"] as const) if (d[ch] && allowed.has(ch)) channels[ch] = d[ch];
  return {
    ok: true as const,
    prefs: {
      timezone: d.timezone,
      quietStart: d.quietStart === "" ? null : d.quietStart,
      quietEnd: d.quietEnd === "" ? null : d.quietEnd,
      minGap: d.minGapPts / 100,
      minConfidence: d.minConfidencePct / 100,
      watchlistOnly: d.watchlistOnly,
      alertTypes: d.alertTypes,
      channels,
    },
  };
}
