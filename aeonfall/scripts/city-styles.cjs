// Renders the city style sheet (?styles=1) in colour and grayscale into docs/screenshots/city-styles/.
// Usage: node scripts/city-styles.cjs [baseUrl]
const { chromium } = require("playwright");
const path = require("path");
const base = process.argv[2] || "http://localhost:5173/";
const out = path.join(__dirname, "..", "docs", "screenshots", "city-styles");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1300, height: 2000 }, deviceScaleFactor: 1 });
  p.on("pageerror", (e) => console.log("pageerror:", e.message));
  for (const [q, f] of [["1", "styles"], ["gray", "styles-gray"]]) {
    await p.goto(`${base}?styles=${q}`);
    await p.waitForSelector("#sheet canvas");
    await p.waitForTimeout(300);
    await (await p.$("#sheet")).screenshot({ path: path.join(out, `${f}.png`) });
    console.log("wrote", f);
  }
  await b.close();
})();
