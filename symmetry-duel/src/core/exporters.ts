/** CSV and PNG share-card export. */
import { effectiveScore } from "./symmetry";
import type { Face } from "./types";

export interface RankedRow {
  rank: number;
  face: Face;
  vote: number;
}

export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote when needed, and defuse spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function rankingToCsv(rows: RankedRow[], groupName = ""): string {
  const header = [
    "rank",
    "name",
    "your_vote_0_10",
    "measured_0_100",
    "wins",
    "losses",
    "elo",
    "eyes",
    "brows",
    "nostrils",
    "mouth",
    "jaw",
    "photo_note",
  ];
  const lines = [header.join(",")];
  for (const { rank, face, vote } of rows) {
    const measured = effectiveScore(face.analysis, face.overrideSoftIssues);
    const feat = (k: string) => {
      if (measured === null) return "";
      const f = face.analysis?.features.find((x) => x.key === k);
      return f ? f.score.toFixed(1) : "";
    };
    const note = face.analysis?.issues.map((i) => i.message).join(" ") ?? "not measured";
    lines.push(
      [
        rank,
        face.name,
        vote.toFixed(1),
        measured === null ? "" : measured.toFixed(1),
        face.wins,
        face.losses,
        Math.round(face.elo),
        feat("eyes"),
        feat("brows"),
        feat("nostrils"),
        feat("mouth"),
        feat("jaw"),
        note,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  const title = groupName ? `# ${groupName.replace(/[\r\n]/g, " ")}\n` : "";
  return `${title}${lines.join("\n")}\n`;
}

/** Draws a 1080x1350 share card with the top of the ranking. */
export async function renderShareCard(
  rows: RankedRow[],
  images: Map<string, CanvasImageSource>,
  opts: { title: string; dark: boolean },
): Promise<HTMLCanvasElement> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  const fg = opts.dark ? "#f4f3fa" : "#15141c";
  const muted = opts.dark ? "#a3a1b5" : "#5d5b6e";
  const bg = opts.dark ? "#0f0f14" : "#f6f5fb";
  const card = opts.dark ? "#1b1a24" : "#ffffff";
  const accent = "#6d4aff";

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, "#6d4aff");
  grad.addColorStop(1, "#ff5c8a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 14);

  const font = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillStyle = fg;
  ctx.font = `800 64px ${font}`;
  ctx.fillText(truncate(ctx, opts.title, W - 120), 60, 120);
  ctx.fillStyle = muted;
  ctx.font = `500 30px ${font}`;
  ctx.fillText("Symmetry Duel · ranked by facial symmetry", 60, 168);

  const top = rows.slice(0, 8);
  const rowH = 118;
  let y = 220;
  for (const r of top) {
    roundRect(ctx, 60, y, W - 120, rowH - 16, 24);
    ctx.fillStyle = card;
    ctx.fill();
    ctx.fillStyle = r.rank === 1 ? accent : muted;
    ctx.font = `800 44px ${font}`;
    ctx.textAlign = "center";
    ctx.fillText(String(r.rank), 115, y + 66);
    ctx.textAlign = "left";
    const img = images.get(r.face.id);
    if (img) {
      ctx.save();
      roundRect(ctx, 160, y + 11, 80, 80, 40);
      ctx.clip();
      drawCover(ctx, img, r.face.width, r.face.height, 160, y + 11, 80, 80);
      ctx.restore();
    }
    ctx.fillStyle = fg;
    ctx.font = `700 38px ${font}`;
    ctx.fillText(truncate(ctx, r.face.name, 430), 264, y + 52);
    ctx.fillStyle = muted;
    ctx.font = `500 26px ${font}`;
    const measured = effectiveScore(r.face.analysis, r.face.overrideSoftIssues);
    ctx.fillText(
      `${r.face.wins}W · ${r.face.losses}L${measured === null ? "" : ` · measured ${Math.round(measured)}`}`,
      264,
      y + 88,
    );
    pill(ctx, W - 230, y + 20, 150, 64, r.vote.toFixed(1), accent, font);
    y += rowH;
  }
  if (rows.length > top.length) {
    ctx.fillStyle = muted;
    ctx.font = `500 28px ${font}`;
    ctx.fillText(`+ ${rows.length - top.length} more`, 60, y + 30);
  }
  ctx.fillStyle = muted;
  ctx.font = `500 26px ${font}`;
  ctx.textAlign = "center";
  ctx.fillText("Symmetry is not attractiveness or worth. Scores are rough measurements.", W / 2, H - 50);
  ctx.textAlign = "left";
  return c;
}

function pill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  color: string,
  font: string,
) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `800 36px ${font}`;
  ctx.textAlign = "center";
  ctx.fillText(text, x + w / 2, y + h / 2 + 13);
  ctx.textAlign = "left";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  iw: number,
  ih: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s;
  const dh = ih * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2.6, dw, dh);
}

function truncate(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}
