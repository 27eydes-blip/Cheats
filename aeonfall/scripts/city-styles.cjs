// Renders the city showcase sheets into docs/screenshots/cities/.
// Usage: node scripts/city-styles.cjs [baseUrl] [only]
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const base = process.argv[2] || "http://localhost:5173/";
const only = process.argv[3] || "";
const out = path.join(__dirname, "..", "docs", "screenshots", "cities");
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 2300, height: 3200 }, deviceScaleFactor: 1 });
  p.on("pageerror", (e) => console.log("pageerror:", e.message));
  const sheets = [["styles=1", "showcase"], ["styles=gray", "showcase-gray"], ["dunes=1", "dunewalkers"], ["dunes=gray", "dunewalkers-gray"], ["lod=1", "lod"]];
  for (const [q, f] of sheets) {
    if (only && !f.startsWith(only)) continue;
    await p.goto(`${base}?${q}`);
    await p.waitForSelector("#sheet canvas");
    await p.waitForTimeout(400);
    await (await p.$("#sheet")).screenshot({ path: path.join(out, `${f}.png`) });
    console.log("wrote", f);
  }
  await b.close();
})();
