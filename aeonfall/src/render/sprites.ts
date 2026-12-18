/** 8×8 creature sprites (two walk frames each), facing right. Letters reference PAL. */
export const CREATURE_SPRITES: Record<string, [string[], string[]]> = {
  bleatling: [
    [
      "........",
      "..ww....",
      ".wwwww..",
      "wwwwwwkk",
      "wwwwwwkG",
      ".wwwww..",
      ".k...k..",
      "........",
    ],
    [
      "........",
      "........",
      "..www...",
      ".wwwwwkk",
      "wwwwwwkG",
      "wwwwww..",
      "..k.k...",
      "........",
    ],
  ],
  tuskhog: [
    [
      "........",
      "........",
      ".NNnn...",
      "NnnnnnNk",
      "nnnnnnnw",
      ".nnnnnn.",
      ".N..N...",
      "........",
    ],
    [
      "........",
      "........",
      ".NNnn...",
      "NnnnnnNk",
      "nnnnnnnw",
      ".nnnnnn.",
      "..N..N..",
      "........",
    ],
  ],
  emberfox: [
    [
      "........",
      "......o.",
      ".....ook",
      "Y...oooo",
      "Yoooooo.",
      ".oowoo..",
      ".o...o..",
      "........",
    ],
    [
      "........",
      "......o.",
      "Y....ook",
      "Yo..oooo",
      ".ooooooo",
      ".oowoo..",
      "..o.o...",
      "........",
    ],
  ],
  glimfin: [
    [
      "........",
      "........",
      "...cc...",
      "c.cccckc",
      "cccwcccc",
      "c.cccc..",
      "........",
      "........",
    ],
    [
      "........",
      "........",
      "...cc...",
      ".ccccckc",
      "ccwccccc",
      ".ccccc..",
      "........",
      "........",
    ],
  ],
};

/** Peoples: each has its own silhouette (helm, hat, hood, turban, tall cowl), two walk frames. */
const FOLK: Record<string, string[]> = {
  stonekin: [ // stocky, iron helm, big beard
    "...GG...",
    "..GGGG..",
    "..aaaa..",
    "..nnnn..",
    ".gnnnng.",
    ".gggggg.",
    "..gooG..",
    "..N..N..",
  ],
  tidewrights: [ // wide sailor's hat, blue coat
    "........",
    ".wwwwww.",
    "..AAAA..",
    "..AkAk..",
    "..bbbb..",
    ".bbwwbb.",
    "..bbbb..",
    "..N..N..",
  ],
  greenfolk: [ // leaf hood, green cloak
    "...ll...",
    "..elle..",
    "..eaae..",
    "..eaae..",
    ".eeyyee.",
    ".eeeeee.",
    "..eeee..",
    "..n..n..",
  ],
  dunewalkers: [ // white turban, orange robe and veil
    "..www...",
    ".wwwww..",
    "..AAk...",
    "..wwww..",
    ".oooooo.",
    ".oowooo.",
    "..oooo..",
    ".N...N..",
  ],
  ashborn: [ // tall cowl, ember eyes
    "...KK...",
    "..KKKK..",
    "..GhhG..",
    "..KGGK..",
    ".KKhKKK.",
    ".KKKKKK.",
    "..KKKK..",
    "..K..K..",
  ],
  gloamkin: [ // deep black hood, red eyes, violet robe
    "..xxxx..",
    ".xxxxxx.",
    ".xrkkrx.",
    ".xxkkxx.",
    "xPPxPPPx",
    ".PPPPPP.",
    "..PPPP..",
    "..x..x..",
  ],
  mirefolk: [ // wide reed hat, river-blue smock, bare feet
    "..ssss..",
    ".SsssssS",
    "..AkAk..",
    "..AAAA..",
    ".ccSccc.",
    ".cccccc.",
    "..cccc..",
    "..A..A..",
  ],
  gildborn: [ // golden circlet, violet silk robe trimmed with gold
    "..H.H.H.",
    "..HHHH..",
    "..akak..",
    "..aaaa..",
    ".PPHHPP.",
    ".PPpHPP.",
    "..PHHP..",
    "..H..H..",
  ],
  lumenari: [ // scholar's square cap, rose robe, lens on a chain
    "........",
    ".BBBBBB.",
    "..akak..",
    "..aaaa..",
    ".mmcmmm.",
    ".mmmmmm.",
    "..mmmm..",
    "..B..B..",
  ],
  saltreavers: [ // bone-white bandana, blood-red jerkin, tarred boots
    "........",
    "..wwww..",
    ".wwkAk..",
    "..AAAA..",
    ".RRnRRR.",
    ".RRRRRR.",
    "..RRRR..",
    "..k..k..",
  ],
  cloudsworn: [ // saffron hood, periwinkle robe
    "...yy...",
    "..yyyy..",
    "..yaay..",
    "..aaaa..",
    ".ttyttt.",
    ".tttttt.",
    "..tttt..",
    "..y..y..",
  ],
  vorsk: [ // brown fur hat with ear flaps, long frost-grey greatcoat with a white fur collar and a red armband
    "..NNNN..",
    ".NNNNNN.",
    ".NaakN..",
    "..aaaa..",
    ".VwwwVV.",
    ".rVVVVV.",
    "..VVVV..",
    "..k..k..",
  ],
  xyl: [ // a big green head with huge black eyes, a violet suit, thin legs
    ".llllll.",
    "lllllll.",
    "lkklkkl.",
    ".llllll.",
    "..PppP..",
    "..pppp..",
    "..PppP..",
    "..l..l..",
  ],
  coreborn: [ // a silver helper robot with a cyan visor and antenna
    "....c...",
    "...GG...",
    "..GccG..",
    "..GGGG..",
    ".gGwwGg.",
    ".gGccGg.",
    "..GGGG..",
    "..g..g..",
  ],
};

function walk(rows: string[]): [string[], string[]] {
  // Second frame: feet step outward by one pixel.
  const feet = rows[7].split("");
  const out = Array(8).fill(".");
  const idx = feet.flatMap((c, i) => (c === "." ? [] : [i]));
  idx.forEach((i, k) => {
    const j = Math.max(0, Math.min(7, i + (k === 0 ? -1 : 1)));
    out[j] = feet[i];
  });
  return [rows, [...rows.slice(0, 7), out.join("")]];
}

for (const [k, rows] of Object.entries(FOLK)) CREATURE_SPRITES[k] = walk(rows);

CREATURE_SPRITES.caravan = [
  [
    "........",
    "...ss...",
    "..sSSs..",
    "..SSSSn.",
    ".nnnnnnn",
    ".nwnnnwn",
    "..k...k.",
    "........",
  ],
  [
    "........",
    "...ss...",
    "..sSSs..",
    "..SSSSn.",
    ".nnnnnnn",
    ".nwnnnwn",
    "...k.k..",
    "........",
  ],
];
CREATURE_SPRITES.ship = [
  [
    "...n....",
    "...nw...",
    "...nww..",
    "...nwww.",
    "...n....",
    "nnnnnnnn",
    ".NNNNNN.",
    "..cccc..",
  ],
  [
    "...n....",
    "...nw...",
    "...nww..",
    "...nwww.",
    "...n....",
    "nnnnnnnn",
    ".NNNNNN.",
    ".c....c.",
  ],
];

/** Soldiers and raiders carry a spear (drawn over the folk sprite). */
export function armed(rows: readonly string[]): string[] {
  return rows.map((r, y) => {
    const ch = y === 0 ? "G" : y < 7 ? "n" : r[7];
    return r.slice(0, 7) + ch;
  });
}

/** Dot colour per species for far-zoom LOD rendering. */
export const CREATURE_DOT: Record<string, string> = {
  bleatling: "#f4f0e6",
  tuskhog: "#8a5a34",
  emberfox: "#e8792e",
  glimfin: "#5fd3e8",
  stonekin: "#c8c0b0",
  tidewrights: "#6aa8ff",
  greenfolk: "#8ae86a",
  dunewalkers: "#ffb060",
  ashborn: "#ff6a3a",
  gloamkin: "#e8203a",
  mirefolk: "#5fd3e8",
  gildborn: "#ffd23f",
  lumenari: "#f070c0",
  saltreavers: "#c83a3a",
  cloudsworn: "#a0a0f0",
  vorsk: "#a01e24",
  xyl: "#58e070",
  coreborn: "#30e0ff",
  caravan: "#e0c080",
  ship: "#ffffff",
  warship: "#c8d0d8",
  warplane: "#f4f8ff",
  warmachine: "#3a402c",
};
