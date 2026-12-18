// citizenArt.ts: pure pixel data, 8x12 native pixels, no scaling inside.
export type Rgb = [number, number, number];
export interface PeopleStyle {
  body: Rgb;   // shirt, one saturated colour per people
  trim: Rgb;   // belt / collar
  hair: Rgb;   // or hat colour
  hat?: 'none' | 'cap' | 'wide' | 'cowl' | 'turban';
  /** Skin colour (default: warm human skin). */
  skin?: Rgb;
  tool?: 'none' | 'axe' | 'fork' | 'staff';
}

const W = 8, H = 12;

// h hair/hat, s skin, e eye, b body, d body shade, t trim, p pants, k boots
const BASE = [
  '..hhhh..',
  '.hhhhhh.',
  '.hsesss.',
  '..ssss..',
  '.bbbbbb.',
  'sbbbbbbs',
  'sbddddbs',
  '.tttttt.',
  '.pppppp.',
  '.pp..pp.',
  '.pp..pp.',
  '.kk..kk.',
];
const WALK_B = { 9: '..pppp..', 10: '..pppp..', 11: '..kkkk..' } as Record<number, string>;

const HATS: Record<string, string[]> = {
  none: [],
  cap:  ['..hhhh..', '.hhhhhh.'],
  wide: ['hhhhhhhh', '.hhhhhh.'],            // brim wider than head
  cowl: ['...hh...', '..hhhh..'],            // pointed, Ashborn
  turban: ['.hhhhhh.', 'hhhhhhhh'],          // Dunewalkers
};
const TOOLS: Record<string, [number, number][]> = { // [x, y] outside body, drawn in grey/brown
  none: [],
  axe: [[0,3],[0,4],[1,3],[0,5],[0,6]],
  fork: [[0,2],[0,3],[0,4],[0,5],[0,6],[0,7]],
  staff: [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6],[7,7]],
};

const mul = (c: Rgb, f: number): Rgb => [c[0]*f|0, c[1]*f|0, c[2]*f|0];
const SKIN: Rgb = [232, 180, 130];
const PANTS: Rgb = [58, 52, 78];
const BOOT: Rgb = [38, 30, 30];
const EYE: Rgb = [30, 24, 30];
const OUTLINE: Rgb = [24, 20, 36];
const WOOD: Rgb = [140, 98, 60];
const IRON: Rgb = [200, 204, 212];

export function citizenPixels(style: PeopleStyle, frame: 0 | 1, facingLeft: boolean) {
  const rows = BASE.slice();
  if (frame === 1) for (const k in WALK_B) rows[+k] = WALK_B[k];
  const hat = HATS[style.hat ?? 'cap'];
  hat.forEach((r, i) => (rows[i] = r));

  const pal: Record<string, Rgb> = {
    h: style.hair, s: style.skin ?? SKIN, e: EYE, b: style.body, d: mul(style.body, 0.72),
    t: style.trim, p: PANTS, k: BOOT,
  };
  // grid with 1px margin for outline and tool
  const gw = W + 2, gh = H + 2;
  const g: (Rgb | null)[][] = Array.from({ length: gh }, () => Array(gw).fill(null));
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (pal[ch]) g[y+1][x+1] = pal[ch]; }));
  for (const [x, y] of TOOLS[style.tool ?? 'none'])
    g[y+1][x+1] = y < 4 ? IRON : WOOD;

  // 1px dark outline (4-neighbour dilation) so the figure reads on any ground
  const out = g.map(r => r.slice());
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (!g[y][x]) {
    if ([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) => g[y+dy]?.[x+dx])) out[y][x] = OUTLINE;
  }
  if (facingLeft) out.forEach(r => r.reverse());
  return out; // (H+2) rows x (W+2) cols of Rgb | null
}

const cache = new Map<string, HTMLCanvasElement>();
export function citizenCanvas(key: string, style: PeopleStyle, frame: 0 | 1, left: boolean) {
  const id = `${key}|${frame}|${left}`;
  let c = cache.get(id);
  if (c) return c;
  const px = citizenPixels(style, frame, left);
  c = document.createElement('canvas');
  c.width = px[0].length; c.height = px.length + 2;   // +2 rows for shadow
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0.28)';                    // soft ground shadow
  g.fillRect(2, c.height - 2, c.width - 4, 1);
  g.fillRect(1, c.height - 3, c.width - 2, 1);
  px.forEach((r, y) => r.forEach((p, x) => {
    if (p) { g.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`; g.fillRect(x, y, 1, 1); }
  }));
  cache.set(id, c);
  return c;
}

// Draw on the low-res buffer at INTEGER coordinates, never fractional.
export function drawCitizen(
  ctx: CanvasRenderingContext2D, c: HTMLCanvasElement, wx: number, wy: number,
) {
  ctx.drawImage(c, Math.round(wx - c.width / 2), Math.round(wy - c.height + 2));
}

// Example styles
export const STYLES: Record<string, PeopleStyle> = {
  tidewrights: { body: [52,120,220], trim: [240,200,60], hair: [236,236,240], hat: 'cap',    tool: 'fork' },
  dunewalkers: { body: [226,128,56], trim: [250,230,200], hair: [250,246,236], hat: 'turban', tool: 'none' },
  ashborn:     { body: [90,70,110],  trim: [220,70,50],   hair: [60,50,70],    hat: 'cowl',   tool: 'staff' },
  stonekin:    { body: [120,130,150], trim: [230,190,70], hair: [150,100,60],   hat: 'wide',   tool: 'axe' },
  // Added for the fifth people (not in the pasted examples): leaf-green shirt, bark belt, hood.
  greenfolk:   { body: [92,176,64],  trim: [122,84,46],   hair: [47,110,52],   hat: 'cap',    tool: 'fork' },
  // The sixth people: violet-black robe, blood-red trim, pale hair under a deep cowl.
  gloamkin:    { body: [58,42,82],   trim: [232,32,58],   hair: [207,202,216], hat: 'cowl',   tool: 'staff' },
  // Marsh folk: river-blue smock, reed-yellow trim, wide reed hat, eel fork.
  mirefolk:    { body: [32,192,228], trim: [216,194,122], hair: [70,50,32],    hat: 'wide',   tool: 'fork' },
  // Merchant princes: violet silk, gold trim and a gold circlet.
  gildborn:    { body: [106,30,138], trim: [255,213,74],  hair: [230,196,120], hat: 'cap',    tool: 'none' },
  // Scholars: rose robe, ink-blue trim and cap.
  lumenari:    { body: [240,112,192], trim: [42,42,106],  hair: [90,60,40],    hat: 'cap',    tool: 'none' },
  // Sea raiders: blood-red jerkin, bone-white bandana, axe.
  saltreavers: { body: [128,16,16],  trim: [232,224,208], hair: [200,160,90],  hat: 'cap',    tool: 'axe' },
  // Sky monks: periwinkle robe, saffron hood, staff.
  cloudsworn:  { body: [160,160,240], trim: [240,176,48],  hair: [40,30,30],    hat: 'cowl',   tool: 'staff' },
  // Northerners: a long frost-grey greatcoat trimmed with white fur, a brown fur hat, a pick.
  vorsk:       { body: [80,136,136],  trim: [232,228,220], hair: [200,170,120], hat: 'wide',   tool: 'axe' },
  // Star visitors: a violet suit with a glowing green trim; green skin, no hair.
  xyl:         { body: [120,56,200], trim: [124,252,176], hair: [124,224,106], hat: 'none',   tool: 'staff', skin: [124,224,106] },
  // Machine-tenders: a clean white suit with a cyan stripe; their robots carry the tools.
  coreborn:    { body: [0,184,200],  trim: [232,238,244], hair: [60,44,36],    hat: 'cap',    tool: 'none' },
};

/** The style of a people by key; armed citizens (soldiers, guards) carry the iron-tipped staff. */
export function citizenStyle(people: string, armed = false): PeopleStyle {
  const s = STYLES[people] ?? STYLES.stonekin;
  return armed ? { ...s, tool: 'staff' } : s;
}
