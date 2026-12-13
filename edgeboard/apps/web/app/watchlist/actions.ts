"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { canAddToWatchlist } from "@edgeboard/core";
import { getViewer } from "@/lib/auth";
import { getStore, persist } from "@/lib/store";

const ID = /^[\w-]{1,80}$/;

export async function toggleWatch(form: FormData): Promise<void> {
  const marketId = String(form.get("marketId") ?? "");
  const back = String(form.get("back") ?? "/watchlist");
  const safeBack = back.startsWith("/") && !back.startsWith("//") ? back : "/watchlist";
  const { user } = await getViewer();
  if (!user) redirect("/login");
  if (!ID.test(marketId)) redirect(safeBack);
  const store = await getStore();
  const list = await store.watchlist(user.id);
  if (list.includes(marketId)) {
    await store.removeWatch(user.id, marketId);
  } else {
    if (!canAddToWatchlist(user.plan, list.length)) redirect(`/watchlist?limit=1`);
    if (!(await store.getMarket(marketId))) redirect(safeBack);
    await store.addWatch(user.id, marketId);
  }
  persist(store);
  revalidatePath(safeBack);
  redirect(safeBack);
}
