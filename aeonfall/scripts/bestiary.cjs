// Renders the bestiary sheet (?bestiary=1) in colour and grayscale into docs/screenshots/.
const { chromium } = require("playwright");
const path = require("path");
const base = process.argv[2] || "http://localhost:5173/";
const out = path.join(__dirname, "..", "docs", "screenshots");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 4200 }, deviceScaleFactor: 1 });
  p.on("pageerror", (e) => console.log("pageerror:", e.message));
  for (const [q, f] of [["1", "bestiary"], ["gray", "bestiary-gray"]]) {
    await p.goto(`${base}?bestiary=${q}`);
    await p.waitForSelector("#sheet canvas");
    await p.waitForTimeout(300);
    await (await p.$("#sheet")).screenshot({ path: path.join(out, `${f}.png`) });
    console.log("wrote", f);
  }
  await b.close();
})();
