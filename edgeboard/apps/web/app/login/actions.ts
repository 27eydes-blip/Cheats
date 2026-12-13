"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { authConfigured, env } from "@/lib/env";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { supabaseServer } from "@/lib/supabase/server";

export async function sendMagicLink(form: FormData): Promise<void> {
  if (!authConfigured()) redirect("/dashboard");
  const email = z.email().max(254).safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) redirect("/login?error=email");
  const ip = clientIp(await headers());
  if (!rateLimit(`login:${ip}`, 5, 15 * 60_000).ok || !rateLimit(`login:${email.data}`, 3, 15 * 60_000).ok) redirect("/login?error=rate");
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithOtp({ email: email.data, options: { emailRedirectTo: `${env.appUrl}/auth/callback` } });
  if (error) redirect("/login?error=send");
  redirect("/login?sent=1");
}
