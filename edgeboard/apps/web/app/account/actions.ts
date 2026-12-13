"use server";
import { redirect } from "next/navigation";
import { PLANS } from "@edgeboard/core";
import { hashApiKey, newApiKey } from "@/lib/apiKey";
import { getViewer } from "@/lib/auth";
import { authConfigured } from "@/lib/env";
import { getStore, persist } from "@/lib/store";
import { supabaseServer } from "@/lib/supabase/server";

export async function rotateApiKey(_prev: string | null): Promise<string | null> {
  const { user } = await getViewer();
  if (!user || !PLANS[user.plan].apiAccess) return null;
  const key = newApiKey();
  const store = await getStore();
  await store.setApiKeyHash(user.id, hashApiKey(key));
  persist(store);
  return key;
}

export async function signOut(): Promise<void> {
  if (authConfigured()) await (await supabaseServer()).auth.signOut();
  redirect("/");
}
