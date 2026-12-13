# EdgeBoard

Polymarket-only signal tool: watches active markets and flags ones where the market price differs from our estimate, with the evidence. **Information only. It never trades, never touches funds or keys, and gives no personalized advice.**

(Full setup guide is written in the final phase; see DECISIONS.md for design notes.)

```bash
cd edgeboard
pnpm install
pnpm worker seed            # offline demo data from synthetic fixtures
DEMO_MODE=1 pnpm worker ingest --once
pnpm test
```
