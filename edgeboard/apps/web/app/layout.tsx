import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Disclaimer } from "@/components/Disclaimer";
import { getViewer } from "@/lib/auth";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "EdgeBoard: Polymarket signals with the evidence",
  description: "Information-only signals where Polymarket prices differ from our estimate, with evidence and a public track record.",
};

const NAV = [
  ["/dashboard", "Dashboard"],
  ["/track-record", "Track record"],
  ["/watchlist", "Watchlist"],
  ["/alerts", "Alerts"],
  ["/billing", "Pricing"],
  ["/status", "Status"],
] as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  return (
    <html lang="en">
      <body className="min-h-screen text-sm">
        {viewer.demo && (
          <div className="bg-warn/15 border-b border-warn/40 px-4 py-1 text-xs text-warn">
            Demo mode: synthetic data from fixtures, no live Polymarket feed, no real accounts; times follow the fixtures&apos; clock. Plan: <span className="num">{viewer.user?.plan}</span> (switch on <Link href="/billing" className="underline">Pricing</Link>).
          </div>
        )}
        {env.signalsPaused && <div className="bg-down/15 border-b border-down/40 px-4 py-1 text-xs text-down">Signal generation is paused by an operator. Existing signals are shown as of the pause.</div>}
        <header className="border-b border-line">
          <nav className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
            <Link href="/" className="font-semibold tracking-tight">
              Edge<span className="text-accent">Board</span>
            </Link>
            {NAV.map(([href, label]) => (
              <Link key={href} href={href} className="text-muted hover:text-ink">
                {label}
              </Link>
            ))}
            <span className="ml-auto text-muted">
              {viewer.user ? (
                <Link href="/account" className="hover:text-ink">
                  {viewer.demo ? "Demo account" : viewer.user.email} · <span className="uppercase">{viewer.user.plan}</span>
                </Link>
              ) : (
                <Link href="/login" className="link">
                  Sign in
                </Link>
              )}
            </span>
          </nav>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
        <footer className="mt-12 border-t border-line">
          <div className="mx-auto max-w-7xl space-y-2 px-4 py-6">
            <Disclaimer />
            <p className="text-xs text-dim">
              Not affiliated with Polymarket. Data from Polymarket&apos;s public APIs. <Link href="/terms" className="underline">Terms</Link> · <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/track-record" className="underline">Track record</Link>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
