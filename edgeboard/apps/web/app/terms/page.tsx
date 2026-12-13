import { DISCLAIMER_LONG } from "@edgeboard/core";
import { LegalDoc } from "@/components/LegalDoc";

export const metadata = { title: "Terms · EdgeBoard" };

const H = ({ children }: { children: React.ReactNode }) => <h2 className="pt-2 font-semibold">{children}</h2>;

export default function Terms() {
  return (
    <LegalDoc title="Terms of Service" updated="[DATE]">
      <H>1. What EdgeBoard is</H>
      <p>EdgeBoard (&quot;we&quot;) is an information service operated by [COMPANY LEGAL NAME], [ADDRESS]. It shows publicly available Polymarket market data and our own statistical estimates. We flag where a market price differs from our estimate and show the evidence.</p>
      <H>2. Not financial advice</H>
      <p>{DISCLAIMER_LONG}</p>
      <p>Nothing on EdgeBoard is a recommendation to buy, sell or hold any position, or an offer or solicitation of any kind. We do not know your circumstances. You are solely responsible for your decisions and for complying with the laws that apply to you, including whether you may use prediction markets where you live.</p>
      <H>3. We never trade or hold funds</H>
      <p>EdgeBoard never places trades, never asks for or stores wallet private keys or seed phrases, and never takes custody of funds. Anyone claiming otherwise in our name is not us.</p>
      <H>4. Accuracy and track record</H>
      <p>Our estimates are often wrong. Data may be delayed, incomplete or incorrect, including data from third parties. Our public Track Record shows past performance, including poor results; past performance does not predict future results.</p>
      <H>5. Wallet data</H>
      <p>We analyse the behaviour of public blockchain addresses only, display them as hashes, and never attempt to identify the people behind them. You agree not to use EdgeBoard to identify, contact or harass anyone.</p>
      <H>6. Accounts and plans</H>
      <p>Paid plans renew automatically until cancelled in the billing portal. [REFUND POLICY]. We may change prices with [N] days&apos; notice. Free-plan signals are delayed by 15 minutes.</p>
      <H>7. Acceptable use</H>
      <p>No scraping beyond your plan&apos;s API limits, no reselling or redistributing signals or data without written permission, no attempts to break security or rate limits, and no sharing API keys.</p>
      <H>8. Third parties</H>
      <p>We are not affiliated with or endorsed by Polymarket. Links to Polymarket and news sources are provided for verification; their terms apply there.</p>
      <H>9. Liability</H>
      <p>To the maximum extent permitted by law, EdgeBoard is provided &quot;as is&quot; without warranties, and we are not liable for any trading losses or indirect damages. Our total liability is limited to the fees you paid in the [12] months before the claim. [JURISDICTION-SPECIFIC CONSUMER RIGHTS].</p>
      <H>10. Termination, changes, law</H>
      <p>We may suspend accounts that breach these terms. We may update these terms and will notify you of material changes. Governing law: [JURISDICTION]. Contact: [EMAIL].</p>
    </LegalDoc>
  );
}
