import { LegalDoc } from "@/components/LegalDoc";

export const metadata = { title: "Privacy · EdgeBoard" };

const H = ({ children }: { children: React.ReactNode }) => <h2 className="pt-2 font-semibold">{children}</h2>;

export default function Privacy() {
  return (
    <LegalDoc title="Privacy Policy" updated="[DATE]">
      <H>Who we are</H>
      <p>[COMPANY LEGAL NAME], [ADDRESS], is the controller of personal data processed by EdgeBoard. Contact: [PRIVACY EMAIL].</p>
      <H>What we collect</H>
      <ul className="list-disc pl-5">
        <li>Account: email address (for magic-link sign-in), plan, time zone, alert preferences.</li>
        <li>Alert destinations you choose to give us: email, Telegram chat id, Discord webhook URL, phone number (Elite SMS).</li>
        <li>Billing: handled by Stripe. We store your Stripe customer id, not card details.</li>
        <li>API: a one-way hash of your API key, never the key itself.</li>
        <li>Logs: technical request logs and error reports (no passwords, keys or full IP addresses retained beyond [N] days).</li>
      </ul>
      <H>Public market data</H>
      <p>We store public Polymarket market, price and trade data. Wallet addresses from public trades are stored only as salted hashes; we drop profile fields such as names and avatars, and we never try to link a wallet to a person.</p>
      <H>Why and legal bases</H>
      <p>To provide the service you signed up for (contract), to send the alerts you configure (contract/consent), to keep the service secure (legitimate interest), and to meet tax and accounting duties (legal obligation).</p>
      <H>Processors</H>
      <p>Supabase (database and auth), Stripe (payments), Resend (email), Telegram, Discord, Twilio (alerts you enable), Sentry (error reports, if enabled), Anthropic (analysis of public market data and news; no personal data is sent), and our hosting provider [HOST]. [INTERNATIONAL TRANSFER MECHANISMS].</p>
      <H>Retention</H>
      <p>Account data until you delete your account, plus [N] days of backups. Alert logs [N] months. Billing records as required by law.</p>
      <H>Your rights</H>
      <p>Access, correction, deletion, portability, objection and complaint to your supervisory authority, as applicable where you live. Email [PRIVACY EMAIL]. We don&apos;t sell personal data and don&apos;t use advertising trackers.</p>
      <H>Cookies</H>
      <p>Only strictly necessary cookies: your sign-in session (and, in demo mode, a plan-preview cookie).</p>
    </LegalDoc>
  );
}
