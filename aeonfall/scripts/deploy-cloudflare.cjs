// Deploys dist/ as a single Cloudflare Worker with the files inlined (no asset upload step).
// Usage: npm run build && CF_ACCOUNT_ID=... CF_API_TOKEN=... node scripts/deploy-cloudflare.cjs [name]
// (In the cloud session the proxy supplies the token, so CF_API_TOKEN may be a dummy.)
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const name = process.argv[2] || "aeonfall";
const acct = process.env.CF_ACCOUNT_ID, token = process.env.CF_API_TOKEN || "dummy";
if (!acct) throw new Error("set CF_ACCOUNT_ID");
const dist = path.join(__dirname, "..", "dist"), files = {};
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f);
  if (fs.statSync(p).isDirectory()) walk(p); else if (!p.endsWith(".map")) files["/" + path.relative(dist, p)] = fs.readFileSync(p).toString("base64"); } };
walk(dist);
const types = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", png: "image/png", webmanifest: "application/manifest+json" };
const src = `const F=${JSON.stringify(files)};const T=${JSON.stringify(types)};const C=new Map();
function get(p){if(!C.has(p)){const b=atob(F[p]);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);C.set(p,u);}return C.get(p);}
export default{async fetch(req){let p=decodeURIComponent(new URL(req.url).pathname);if(!F[p])p="/index.html";
return new Response(get(p),{headers:{"content-type":T[p.split(".").pop()]||"application/octet-stream","cache-control":p.startsWith("/assets/")?"public, max-age=31536000, immutable":"no-cache"}});}};`;
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "cfw-")), wf = path.join(tmp, "worker.mjs");
fs.writeFileSync(wf, src);
const api = `https://api.cloudflare.com/client/v4/accounts/${acct}/workers/scripts/${name}`;
const auth = ["-H", `Authorization: Bearer ${token}`];
const put = execFileSync("curl", ["-s", "-X", "PUT", api, ...auth, "-F", 'metadata={"main_module":"worker.mjs","compatibility_date":"2026-12-01"};type=application/json', "-F", `worker.mjs=@${wf};type=application/javascript+module`]).toString();
if (!JSON.parse(put).success) throw new Error(put);
execFileSync("curl", ["-s", "-X", "POST", api + "/subdomain", ...auth, "-H", "content-type: application/json", "-d", '{"enabled":true,"previews_enabled":false}']);
const sub = JSON.parse(execFileSync("curl", ["-s", `https://api.cloudflare.com/client/v4/accounts/${acct}/workers/subdomain`, ...auth]).toString()).result.subdomain;
console.log(`deployed: https://${name}.${sub}.workers.dev/`);
