/**
 * World-scale people: a small 5 × 6 figure on the same logical pixel grid as the terrain and
 * the cities (about a third of a house tall), with a 1-px dark outline, a soft shadow and a
 * tool in the hand. Original art. Rows of the figure, top to bottom:
 *   0    hair, or the people's headwear (cap, turban, hood, straw hat, helmet for the armed)
 *   1    the face: hair or a shaded cheek at the back, skin in front
 *   2    shirt, a shaded back arm and the front hand (col 4)
 *   3    the belt in the people's accent
 *   4–5  legs and boots; walk frames swing the legs
 * The canvas is wider and taller than the figure so a raised spear or a swung axe still fits.
 * Pure: returns RGBA pixels.
 */
import { PEOPLES } from "../content/peoples";
import { Load, Tool } from "../content/folklook";
import { hex, u32 } from "./palette";

/** Figure size. */
export const FIG_W = 5;
export const FIG_H = 6;
/** Where the figure's top-left cell sits on the canvas. */
export const FIG_X = 2;
export const FIG_Y = 3;
/** Canvas size: room for the tool in front and above, the outline and a shadow row. */
export const FOLK_W = 12;
export const FOLK_H = 10;
/** Canvas row of the feet (draw with this row on the ground pixel). */
export const FOLK_FEET = FIG_Y + FIG_H - 1;
/** Canvas column over the ground point (the figure's centre). */
export const FOLK_CX = FIG_X + 2;
/** Frames: standing, two walk steps, a tool stroke. */
export const FOLK_FRAMES = 4;
export const F_STAND = 0;
export const F_SWING = 3;

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;

const INK: RGB = [24, 18, 32];
const WHITE: RGB = [255, 248, 236];
const WOOD: RGB = [128, 86, 50];
const IRON: RGB = [214, 218, 228];
const GOLD: RGB = [232, 184, 64];
const BURLAP: RGB = [196, 160, 104];
const HELM: RGB = [150, 156, 172];

/** Hair colours: four natural shades; the Ashborn run to soot, ash-white and ember red. */
const HAIR: RGB[] = [hex("#2a1c16"), hex("#5c3a22"), hex("#a8602c"), hex("#dcb466")];
const ASH_HAIR: RGB[] = [hex("#1a1420"), hex("#3c3246"), hex("#d8d2e2"), hex("#8a2a2a")];
/** Skin: the people's tone, lighter or darker per person. */
const SKIN_T = [0.16, 0, -0.14, -0.28];

// Cell codes.
const H = 1, HL = 2, S = 3, SD = 4, E = 5, B = 6, BL = 7, BD = 8, T = 9, P = 10, K = 11, W = 12, I = 13, G = 14, SK = 15, HT = 16, HTD = 17;
const LG = 18, LGE = 19, FI = 20, FID = 21, ST = 22, STL = 23, ORE = 24, SH = 25, SHD = 26;
const RG = 27, RGD = 28, RJ = 29, RW = 30, RK = 31, RR = 32, RL = 33, RB = 34, RB2 = 35, ROBE = 36, ROBED = 37, CAPE = 38, CAPED = 39, LENS = 40;
/** Vorsk winter dress: fur, pale fur trim, greatcoat, felt boots, mittens, the red sash. */
const FUR = 41, FURL = 42, COAT = 43, COATD = 44, FELT = 45, MITT = 46, SASH = 47, FURB = 48;
/** Coreborn robots: bright metal, dark metal, the visor glow, the warning light; the Xyl eye. */
const MT = 49, MTD = 50, VIS = 51, WARN = 52, XEYE = 53;

/** Loads carried home in both arms, in front of the chest (figure coords). */
const LOADS: Record<number, [number, number, number][]> = {
  [Load.None]: [],
  // A log over the shoulder: bark with a pale cut end.
  [Load.Log]: [[0, 1, LG], [1, 1, LG], [2, 1, LG], [3, 1, LG], [4, 1, LG], [5, 1, LGE], [-1, 1, LGE]],
  // A fish held up by the tail: silver body, darker back, tail fins.
  [Load.Fish]: [[4, 1, FI], [5, 1, FI], [6, 1, FID], [4, 2, FID], [5, 2, FI], [6, 2, FI], [7, 0, FI], [7, 3, FI], [7, 1, FID], [7, 2, FID]],
  // A block of cut stone.
  [Load.Stone]: [[4, 1, STL], [5, 1, STL], [6, 1, STL], [4, 2, ST], [5, 2, ST], [6, 2, ST]],
  // A lump of ore: dark rock with bright metal in it.
  [Load.Ore]: [[4, 1, ST], [5, 1, ORE], [6, 1, ST], [4, 2, ORE], [5, 2, ST], [6, 2, ORE]],
  // A sheaf of grain, ears up.
  [Load.Sheaf]: [[5, -1, SH], [4, 0, SH], [5, 0, SH], [6, 0, SH], [5, 1, SHD], [5, 2, SHD], [4, 3, SH], [6, 3, SH]],
};

/** Headwear shapes (figure rows -1, 0, 1; facing right): 'X' hat, 'x' hat shade, 'h' hair. */
const HEAD: Record<string, string[]> = {
  hair: [".....", ".hhh.", ".h..."],
  long: [".....", ".hhh.", "hh..."],
  cap: [".....", ".XXXX", ".h..."],
  turban: [".XX..", "XXXX.", ".h..."],
  hood: [".....", ".XXX.", "XX..."],
  straw: ["..X..", "XXXXX", ".h..."],
  helm: [".....", ".XXX.", ".X..."],
  // A tall fur hat with ear flaps.
  fur: [".XXX.", "XXXXX", "X.h.."],
};
/** Each people's headwear when worn (looks with style 0–1 wear it; 2 short hair, 3 long hair). */
const HAT_OF: Record<string, string> = {
  stonekin: "cap", tidewrights: "cap", greenfolk: "straw", dunewalkers: "turban", ashborn: "hood", gloamkin: "hood", mirefolk: "straw", gildborn: "cap", lumenari: "cap", saltreavers: "turban", cloudsworn: "hood", vorsk: "fur", xyl: "hair", coreborn: "cap",
};

/** Tool pixels relative to the figure (facing right; the front hand is at (4, 2)). */
const TOOLS: Record<number, [number, number, number][]> = {
  [Tool.None]: [],
  [Tool.Axe]: [[5, -1, W], [5, 0, W], [5, 1, W], [5, 2, W], [6, -1, I], [6, 0, I]],
  [Tool.Pick]: [[5, 0, W], [5, 1, W], [5, 2, W], [4, -1, I], [5, -1, I], [6, -1, I], [6, 0, I]],
  [Tool.Hoe]: [[5, -2, W], [5, -1, W], [5, 0, W], [5, 1, W], [5, 2, W], [6, -2, I], [6, -1, I]],
  [Tool.Rod]: [[5, 2, W], [5, 1, W], [6, 0, W], [6, -1, W], [7, -2, W], [8, -1, I], [8, 0, I]],
  [Tool.Spear]: [[5, 3, W], [5, 2, W], [5, 1, W], [5, 0, W], [5, -1, W], [5, -2, I], [5, -3, I]],
  [Tool.Sword]: [[5, 2, W], [5, 1, G], [6, 1, G], [5, 0, I], [5, -1, I], [5, -2, I]],
  [Tool.Sack]: [[-1, 0, SK], [0, 0, SK], [-1, 1, SK], [0, 1, SK], [-1, 2, SK]],
};

/** The stroke: the tool brought down in front (a quarter turn about the hand); spears thrust. */
function swung(tool: Tool, px: [number, number, number][]): [number, number, number][] {
  if (tool === Tool.Spear) return [[3, 2, W], [4, 2, W], [5, 2, W], [6, 2, W], [7, 2, I], [8, 2, I]];
  if (tool === Tool.Sack || tool === Tool.None) return px;
  // (dx, dy) about the grip at (5, 2) turns to (-dy, dx).
  return px.map(([x, y, c]) => [5 - (y - 2), 2 + (x - 5), c]);
}

export interface FolkOpts {
  tool?: Tool;
  /** 0..63: skin (bits 0–1), hair colour (2–3), hair style or headwear (4–5). */
  look?: number;
  /** Soldiers and raiders wear an iron helmet. */
  helm?: boolean;
  /** A load carried home (hands full: no tool). */
  load?: Load;
  /** The nation's ruler: regalia, robe and cape (rally: a raised war banner instead of the sceptre). */
  ruler?: boolean;
  rally?: boolean;
  /** A royal guard: plumed helm and a tabard in the nation's colours. */
  guard?: boolean;
}

/**
 * Each people's regalia for its ruler (figure rows -2, -1, 0; facing right). Original designs:
 * 'G' gold, 'g' dark gold, 'J' jewel, 'W' white, 'K' black iron, 'R' ember red, 'L' leaf,
 * 'B' / 'b' the nation's two banner colours, 'h' hair, '.' none.
 */
const REGALIA: Record<string, string[]> = {
  stonekin: [".....", "K.J.K", ".KKK."], // an iron crown set with one stone
  tidewrights: [".....", ".BBB.", "GBBBG"], // a gold-edged bicorne
  greenfolk: [".....", "L.L.L", ".LGL."], // a circlet of leaves
  dunewalkers: [".WW..", "WWJW.", "WWWW."], // a tall turban with a jewel
  ashborn: ["K...K", ".KRK.", ".KKK."], // horned circlet with an ember
  gloamkin: [".....", ".KKK.", "KKKKK"], // the Watcher's visor helm
  mirefolk: [".L.L.", ".gLg.", ".ggg."], // a reed crown with fronds
  gildborn: ["G.G.G", "GGJGG", ".GGG."], // a towering gold crown
  lumenari: [".BB..", ".BBB.", "BBBBB"], // a scholar's tall hat
  saltreavers: ["...W.", ".KKKW", "KKGKK"], // a captain's hat with a plume
  cloudsworn: ["..W..", ".WGW.", "WWWWW"], // a tall white hood with a gold sun
  vorsk: [".KKK.", "KBBBK", "KKKKK"], // the Chairman's peaked officer's cap, band in the nation's red
  xyl: [".b.b.", ".B.B.", "....."], // the Overmind's two glowing feelers
  coreborn: ["..b..", ".WWW.", "WbbbW"], // a white helmet with a glowing visor band
};
const DEFAULT_REGALIA = [".....", "G.G.G", ".GJG."];

/** Figure cell (x, y) → canvas index. */
export const figAt = (x: number, y: number) => (y + FIG_Y) * FOLK_W + x + FIG_X;

/**
 * One person, facing right: frame 0 standing, 1–2 walking, 3 a tool stroke.
 * Returns FOLK_W × FOLK_H pixels; the feet stand on canvas row FOLK_FEET.
 */
export function folkFrame(people: number, frame: number, o: FolkOpts = {}): Uint32Array {
  const p = PEOPLES[people];
  const { skin, folk, accent } = p.palette;
  const key = p.cityStyle === "dunewalkers" ? "dunewalkers" : p.key;
  const look = o.look ?? 0;
  const tool = o.tool ?? Tool.None;
  const style = (look >> 4) & 3;
  const k = new Uint8Array(FOLK_W * FOLK_H);
  const set = (x: number, y: number, v: number) => {
    const cx = x + FIG_X;
    const cy = y + FIG_Y;
    if (cx < 0 || cy < 0 || cx >= FOLK_W || cy >= FOLK_H - 1) return;
    k[cy * FOLK_W + cx] = v;
  };
  // Face (row 1): a shaded back cheek, then skin (too small for an eye; the outline does it).
  set(1, 1, SD);
  set(2, 1, S);
  set(3, 1, S);
  // Hair or headwear over the top (the Dunewalkers keep the turban on).
  const head = o.helm ? "helm" : style < 2 || key === "dunewalkers" ? HAT_OF[key] ?? "hair" : style === 2 ? "hair" : "long";
  HEAD[head].forEach((row, r) => [...row].forEach((ch, x) => {
    const y = r - 1;
    if (ch === "X") set(x, y, HT);
    else if (ch === "x") set(x, y, HTD);
    else if (ch === "h") set(x, y, y <= 0 ? HL : H);
  }));
  // Stonekin men wear their beards long: a beard under the face.
  const beard = key === "stonekin" && !(look & 32);
  // Shirt: one row with a shaded back arm and the front hand, then the belt.
  set(0, 2, BD);
  for (let x = 1; x <= 3; x++) set(x, 2, B);
  if (beard) set(3, 2, H);
  set(4, 2, S);
  for (let x = 1; x <= 3; x++) set(x, 3, T);
  if (o.ruler) {
    // Regalia over the head (it replaces hair and hat), a long robe to the ground, a cape behind.
    for (let y = -2; y <= 0; y++) for (let x = 0; x < 5; x++) set(x, y, 0);
    set(1, 0, H);
    const reg = REGALIA[key] ?? DEFAULT_REGALIA;
    const code: Record<string, number> = { G: RG, g: RGD, J: RJ, W: RW, K: RK, R: RR, L: RL, B: RB, b: RB2, h: H };
    reg.forEach((row, r) => [...row].forEach((ch, x) => { if (code[ch]) set(x, r - 2, code[ch]); }));
    if (key === "gloamkin") {
      // The visor covers the face: one red lens where the eye would be.
      set(1, 1, RK);
      set(2, 1, RK);
      set(3, 1, RR);
    }
    if (key === "lumenari") set(3, 1, LENS);
    // Robe: chest with a gold collar, a gold sash, then a flared hem that sways as they walk.
    set(1, 2, RG);
    set(2, 2, ROBE);
    set(3, 2, ROBE);
    for (let x = 1; x <= 3; x++) set(x, 3, x === 2 ? RJ : RG);
    const hem = frame === 1 ? ["ROO..", ".ROOO"] : frame === 2 ? [".ROOO", "ROOO."] : [".ROO.", "ROOOO"];
    hem.forEach((row, y) => [...row].forEach((ch, x) => ch !== "." && set(x, 4 + y, ch === "R" ? ROBED : ROBE)));
    // The cape falls behind from the shoulders.
    set(0, 2, CAPE);
    set(0, 3, CAPE);
    set(-1, 4, CAPED);
    set(-1, 5, CAPED);
    set(0, 4, CAPE);
    // The hand: a sceptre, or in wartime a raised war banner in the nation's colours.
    set(4, 2, S);
    if (o.rally) {
      for (let y = -3; y <= 3; y++) set(5, y, W);
      for (const [x, y] of [[6, -3], [7, -3], [6, -2], [7, -2], [6, -1]]) set(x, y, (x + y) % 2 ? RB : RB2);
    } else {
      set(5, 0, RJ);
      set(5, 1, RG);
      set(5, 2, RG);
      set(5, 3, RGD);
    }
  } else {
    // Legs: standing, then two steps.
    const legs = frame === 1 ? [".P.P.", "K...K"] : frame === 2 ? ["..P..", "..K.."] : [".P.P.", ".K.K."];
    legs.forEach((row, y) => [...row].forEach((ch, x) => ch !== "." && set(x, 4 + y, ch === "P" ? P : K)));
    // The tool in the hand (or the sack on the back), brought down on the stroke frame.
    let tp = TOOLS[tool] ?? [];
    if (frame === F_SWING) tp = swung(tool, tp);
    for (const [x, y, c] of tp) set(x, y, c);
    if (o.guard) {
      // A plume on the helm and a tabard in the nation's colours.
      set(2, -2, RB);
      set(3, -2, RB);
      set(1, -1, RB2);
      set(1, 2, RB);
      set(2, 2, RB2);
      set(3, 2, RB);
    }
  }
  if (key === "vorsk" && !o.ruler) {
    // Dressed for the deep winter: a fur ushanka (pale fur brim turned up, ear flaps down), a
    // long greatcoat to the knee with a white fur collar and a red sash, mittens, felt boots.
    // Soldiers wear the same hat in army grey instead of an iron helmet.
    for (let y = -2; y <= 0; y++) for (let x = 0; x < 5; x++) set(x, y, 0);
    for (let x = 1; x <= 3; x++) set(x, -1, FUR);
    for (let x = 0; x <= 4; x++) set(x, 0, FURB);
    set(0, 1, FUR); // the back ear flap over the cheek
    set(1, 2, FURL); // white fur collar
    set(0, 2, COATD);
    set(2, 2, COAT);
    set(3, 2, COAT);
    for (let x = 1; x <= 3; x++) set(x, 3, x === 2 ? SASH : COAT);
    set(0, 3, COATD);
    const skirt = frame === 1 ? "CCCC." : frame === 2 ? ".CCCC" : ".CCC.";
    [...skirt].forEach((ch, x) => ch !== "." && set(x, 4, COATD)); // the skirt falls in shade
    const boots = frame === 1 ? "F...F" : frame === 2 ? "..F.." : ".F.F.";
    for (let x = 0; x < 5; x++) set(x, 5, boots[x] === "F" ? FELT : 0);
    if (o.load === undefined || o.load === Load.None) set(4, 2, MITT);
    if (o.helm) {
      for (let x = 1; x <= 3; x++) set(x, -1, HTD);
      for (let x = 0; x <= 4; x++) set(x, 0, HT);
      set(0, 1, HTD);
      set(2, -1, SASH);
    }
  }
  if (key === "xyl" && !o.ruler) {
    // The star visitors: a big bald green head, one huge black eye, a thin neck, a violet suit
    // with a glowing belt. Soldiers wear a silver dome over the skull.
    for (let y = -2; y <= 0; y++) for (let x = 0; x < 5; x++) set(x, y, 0);
    for (let x = 1; x <= 3; x++) set(x, -1, o.helm ? HT : S);
    for (let x = 0; x <= 4; x++) set(x, 0, S);
    set(0, 0, SD);
    set(2, 0, XEYE);
    set(3, 0, XEYE);
    set(1, 1, SD);
    if (o.helm) {
      // The dome comes down over the brow: one eye shows under its rim.
      set(0, 0, HTD);
      set(1, 0, HT);
      set(2, 0, HT);
    }
  }
  // Coreborn work is done by robots: anyone with a tool or a load (and every soldier) is a
  // machine. A pale metal box with an antenna and a glowing visor; soldiers glow red.
  const machine = key === "coreborn" && !o.ruler && (o.helm || tool !== Tool.None || (o.load !== undefined && o.load !== Load.None));
  if (machine) {
    for (let y = -2; y <= 5; y++) for (let x = 0; x < 5; x++) set(x, y, 0);
    set(2, -2, o.helm ? WARN : VIS);
    set(2, -1, MTD);
    for (let x = 1; x <= 4; x++) set(x, 0, MT);
    set(1, 1, MT);
    set(2, 1, MT);
    set(3, 1, VIS);
    set(4, 1, VIS);
    set(0, 2, MTD);
    for (let x = 1; x <= 3; x++) set(x, 2, MT);
    set(4, 2, MTD);
    for (let x = 1; x <= 3; x++) set(x, 3, x === 2 ? VIS : MTD);
    const legs = frame === 1 ? ["M..M.", "M...M"] : frame === 2 ? [".M.M.", "..MM."] : [".M.M.", ".M.M."];
    legs.forEach((row, y) => [...row].forEach((ch, x) => ch === "M" && set(x, 4 + y, MTD)));
    // The tool back in the robot's grip.
    let tp = TOOLS[tool] ?? [];
    if (frame === F_SWING) tp = swung(tool, tp);
    for (const [x, y, c] of tp) set(x, y, c);
  }
  for (const [x, y, c] of LOADS[o.load ?? Load.None] ?? []) set(x, y, c);
  // Colours.
  const sk = hex(skin);
  const t = SKIN_T[look & 3];
  const skinC = t >= 0 ? mix(sk, WHITE, t) : mix(sk, INK, -t);
  const hair = (key === "ashborn" ? ASH_HAIR : HAIR)[(look >> 2) & 3];
  const body = hex(folk.body);
  const hat = o.helm ? HELM : hex(folk.hat);
  const cloth = hex(p.palette.cloth);
  const col: number[] = [];
  col[H] = u32(...hair);
  col[HL] = u32(...mix(hair, WHITE, 0.18));
  col[S] = u32(...skinC);
  col[SD] = u32(...mix(skinC, INK, 0.22));
  col[E] = u32(...INK);
  col[B] = u32(...body);
  col[BL] = u32(...mix(body, WHITE, 0.22));
  col[BD] = u32(...mix(body, INK, 0.3));
  col[T] = u32(...mix(hex(accent), INK, 0.15));
  col[P] = u32(...mix(cloth, INK, 0.7));
  col[K] = u32(...mix([70, 44, 30], INK, 0.35));
  col[W] = u32(...WOOD);
  col[I] = u32(...IRON);
  col[G] = u32(...GOLD);
  col[SK] = u32(...BURLAP);
  col[HT] = u32(...hat);
  col[HTD] = u32(...mix(hat, INK, 0.28));
  col[LG] = u32(118, 76, 42);
  col[LGE] = u32(226, 196, 140);
  col[FI] = u32(188, 214, 230);
  col[FID] = u32(86, 122, 156);
  col[ST] = u32(128, 128, 136);
  col[STL] = u32(186, 186, 192);
  col[ORE] = u32(240, 168, 48);
  col[SH] = u32(238, 200, 84);
  col[SHD] = u32(176, 132, 44);
  const [b1, b2] = p.palette.banner.map((x) => hex(x));
  const tyrant = key === "gloamkin";
  col[RG] = u32(...GOLD);
  col[RGD] = u32(...mix(GOLD, INK, 0.35));
  col[RJ] = u32(...(tyrant ? [214, 30, 40] as RGB : [210, 40, 70] as RGB));
  col[RW] = u32(...WHITE);
  col[RK] = u32(34, 30, 40);
  col[RR] = u32(255, 46, 46);
  col[RL] = u32(70, 168, 72);
  col[RB] = u32(...b1);
  col[RB2] = u32(...b2);
  // The Watcher of the Outer Rim wears black with a red-lined cape.
  const robe = tyrant ? ([30, 26, 36] as RGB) : b1;
  col[ROBE] = u32(...robe);
  col[ROBED] = u32(...mix(robe, INK, 0.35));
  col[CAPE] = u32(...(tyrant ? ([150, 20, 30] as RGB) : b2));
  col[CAPED] = u32(...mix(tyrant ? ([150, 20, 30] as RGB) : b2, INK, 0.3));
  col[LENS] = u32(140, 230, 255);
  col[FUR] = u32(44, 34, 30);
  col[FURL] = u32(226, 220, 206);
  col[FURB] = u32(138, 132, 122);
  col[COAT] = u32(136, 88, 72);
  col[COATD] = u32(78, 50, 40);
  col[FELT] = u32(78, 76, 74);
  col[MITT] = u32(176, 34, 38);
  col[SASH] = u32(196, 36, 40);
  col[MT] = u32(200, 208, 218);
  col[MTD] = u32(92, 100, 114);
  col[VIS] = u32(48, 224, 255);
  col[WARN] = u32(255, 70, 50);
  col[XEYE] = u32(8, 6, 14);
  if (machine && o.helm) {
    col[MT] = u32(130, 138, 150);
    col[MTD] = u32(56, 60, 70);
    col[VIS] = u32(255, 60, 48);
  }
  if (o.helm && key === "vorsk") {
    col[HT] = u32(96, 104, 92);
    col[HTD] = u32(62, 68, 60);
  }
  const out = new Uint32Array(FOLK_W * FOLK_H);
  for (let i = 0; i < k.length; i++) if (k[i]) out[i] = col[k[i]];
  // A soft shadow row under the feet (the outline crosses it under the boots).
  const sy = FOLK_H - 1;
  for (let x = FIG_X; x < FIG_X + FIG_W; x++) out[sy * FOLK_W + x] = u32(...INK, 80);
  out[sy * FOLK_W + FIG_X - 1] = out[sy * FOLK_W + FIG_X + FIG_W] = u32(...INK, 40);
  // 1-px dark outline (4 neighbours, so corners stay open and the figure reads as a person).
  const line = u32(...INK);
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < FOLK_W && y < FOLK_H - 1 && k[y * FOLK_W + x] !== 0;
  for (let y = 0; y < FOLK_H; y++)
    for (let x = 0; x < FOLK_W; x++) {
      if (y < FOLK_H - 1 && k[y * FOLK_W + x]) continue;
      if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) out[y * FOLK_W + x] = line;
    }
  return out;
}
