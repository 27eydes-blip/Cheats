import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { sendMagicLink } from "./actions";

const ERR: Record<string, string> = { email: "That doesn't look like an email address.", rate: "Too many attempts. Try again in 15 minutes.", send: "We couldn't send the link. Try again shortly.", callback: "That sign-in link is invalid or expired." };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  if (env.demoMode) redirect("/dashboard");
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-10">
      <h1 className="text-xl font-semibold">Sign in</h1>
      {sp.sent ? <p className="panel p-3 text-sm">✓ Check your inbox for a sign-in link.</p> : (
        <form action={sendMagicLink} className="panel space-y-3 p-4">
          <label className="block text-sm">Email<input type="email" name="email" required autoComplete="email" className="input mt-1 w-full" /></label>
          <button className="btn w-full" type="submit">Email me a magic link</button>
        </form>
      )}
      {sp.error && <p className="text-sm text-down">✕ {ERR[sp.error] ?? "Something went wrong."}</p>}
      <p className="text-xs text-dim">By signing in you agree to the Terms. EdgeBoard never asks for wallet keys or funds.</p>
    </div>
  );
}
