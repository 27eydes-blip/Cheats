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

/** Dot colour per species for far-zoom LOD rendering. */
export const CREATURE_DOT: Record<string, string> = {
  bleatling: "#f4f0e6",
  tuskhog: "#8a5a34",
  emberfox: "#e8792e",
  glimfin: "#5fd3e8",
};
