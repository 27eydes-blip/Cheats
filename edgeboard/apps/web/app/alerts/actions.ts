"use server";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { parsePrefsForm } from "@/lib/prefs";
import { getStore, persist } from "@/lib/store";

export async function savePrefs(form: FormData): Promise<void> {
  const { user } = await getViewer();
  if (!user) redirect("/login");
  const r = parsePrefsForm(form, user.plan);
  if (!r.ok) redirect(`/alerts?error=${encodeURIComponent(r.error.slice(0, 300))}`);
  const store = await getStore();
  await store.updateUserPrefs(user.id, r.prefs);
  persist(store);
  redirect("/alerts?saved=1");
}
