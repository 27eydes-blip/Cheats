// Copies the MediaPipe vision WASM runtime from node_modules into public/mediapipe
// so the app serves it itself (no CDN, works offline once cached by the service worker).
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const dest = join(root, "public/mediapipe");
const files = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];

if (!existsSync(src)) {
  console.error("copy-mediapipe: @mediapipe/tasks-vision is not installed; run npm install first.");
  process.exit(1);
}
mkdirSync(dest, { recursive: true });
for (const f of files) copyFileSync(join(src, f), join(dest, f));
console.log(`copy-mediapipe: copied ${files.length} files to public/mediapipe`);
