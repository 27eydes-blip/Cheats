/** 8×8 UI icons. Letters reference PAL (src/render/palette.ts). Original art. */
import { CREATURE_SPRITES } from "./sprites";

export const ICONS: Record<string, string[]> = {
  raise: ["...w....", "..www...", ".wwwww..", "...e....", "..eee...", ".eeeee..", "eeeeeee.", "nnnnnnnn"],
  lower: ["........", "nnnnnnnn", ".nnnnnn.", "..nnnn..", "...nn...", ".w.....w", "..w...w.", "...www.."],
  water: ["...c....", "...c....", "..ccc...", ".ccbcc..", ".cbbbc..", ".cbbbc..", "..ccc...", "........"],
  sand: ["........", "........", "....s...", "...sss..", "..sssss.", ".ssSsss.", "sSsssSss", "SSSSSSSS"],
  grass: ["........", ".l...l..", ".l.l.l.l", "llelllel", "eeeeeeee", "nnnnnnnn", "nNnnnNnn", "NNNNNNNN"],
  snow: ["...t....", ".t.w.t..", "..www...", "twwwwwt.", "..www...", ".t.w.t..", "...t....", "........"],
  lava: ["..h.....", ".hHh..h.", ".hHh.hHh", "hhHhhhHh", "RhhhhhhR", "RRhRRhRR", "kRRRRRRk", "kkkkkkkk"],
  forest: ["...e....", "..eEe...", ".eEeEe..", "eEeEeEe.", "..eEe.e.", ".eEeEeEe", "...n..n.", "...n..n."],
  clear: ["........", ".r....r.", "..r..r..", "...rr...", "...rr...", "..r..r..", ".r....r.", "........"],
  // Peoples
  // (folk_* icons are the peoples' sprites, added at the bottom of this file)
  // Creatures (silhouettes are derived)
  bleatling: ["........", "..ww....", ".wwwww..", "wwwwwwkk", "wwwwwwkG", ".wwwww..", ".k...k..", "........"],
  tuskhog: ["........", "........", ".NNnn...", "NnnnnnNk", "nnnnnnnw", ".nnnnnn.", ".N..N...", "........"],
  emberfox: ["........", "......o.", ".....ook", "Y...oooo", "Yoooooo.", ".oowoo..", ".o...o..", "........"],
  glimfin: ["........", "........", "...cc...", "c.cccckc", "cccwcccc", "c.cccc..", "........", "........"],
  wyrm: ["......r.", ".....rrk", "....rrr.", "r..rrr..", "rrrrr...", ".rrrrr..", "..r..r..", "........"],
  mystery: ["..yyyy..", ".yy..yy.", ".....yy.", "....yy..", "...yy...", "...yy...", "........", "...yy..."],
  // Nature
  rain: ["..GGG...", ".GGGGG..", "GGGGGGG.", "........", ".b..b...", "..b..b..", ".b..b...", "..b..b.."],
  seeds: ["........", "...l....", "..lel...", "...n....", "..nYn...", ".nYYYn..", "..nnn...", "........"],
  fire: ["...h....", "..hh....", "..hHh.h.", ".hHHhhh.", ".hHYHHh.", "hHYYYHh.", ".hHYHh..", "..nnn..."],
  lightning: ["....yy..", "...yy...", "..yy....", ".yyyyy..", "...yy...", "..yy....", ".yy.....", "y......."],
  tornado: ["GGGGGGG.", ".GGGGGG.", "..GGGG..", "..GGG...", "...GG...", "...G....", "....G...", "...G...."],
  quake: ["n.....n.", "nn...nn.", ".n...n..", "..n.n...", "...n....", "..n.n...", ".n...n..", "n.....n."],
  // Destruction
  bomb: ["......y.", ".....h..", "....n...", "..kkkk..", ".kkKkkk.", ".kKkkkk.", ".kkkkkk.", "..kkkk.."],
  meteor: ["h.......", ".hh.....", "..hHh...", "...hHn..", "....nnn.", "....nNnn", ".....nnN", "......N."],
  acid: ["...l....", "...l....", "..lll...", ".lllll..", ".llYll..", ".lllll..", "..lll...", "........"],
  ufo: ["........", "...cc...", "..cwwc..", ".GGGGGG.", "GgGgGgGG", ".GGGGGG.", "..y..y..", ".y....y."],
  // Misc
  bless: ["...Y....", ".Y.y.Y..", "..yyy...", "YyyYyyY.", "..yyy...", ".Y.y.Y..", "...Y....", "........"],
  curse: ["........", ".PPPPP..", "PpkpkpP.", "PppppPP.", ".PpPpP..", "..PPP...", ".P.P.P..", "........"],
  magnet: ["........", ".rr..bb.", ".rr..bb.", ".rr..bb.", ".rr..bb.", ".rrrrbb.", "..rrbb..", "........"],
  wizard: ["...p....", "..ppp...", ".ppypp..", "ppppppp.", "..aaa...", "..www...", ".pwwwp..", ".pppppp."],
  bloom: ["........", ".m...a..", "mYm.aYa.", ".m...a..", "..e.e...", "...ee.w.", "..e.ewYw", ".eeeee.w"],
  blizzard: ["..GGG...", ".GwwwG..", "GwwwwwG.", "........", ".w..t..w", "...w..t.", ".t..w...", "...t..w."],
  volcano: ["..h.H...", "...hh...", "...RR...", "..nRRn..", "..nhhn..", ".nNhhNn.", ".NnnnnN.", "NNNNNNNN"],
  drought: ["..y.y...", "...Y....", "y.YYY.y.", "...Y....", "..y.y...", "sSsSsSsS", "S.S..S.S", "SSSSSSSS"],
  sinkhole: ["nnnnnnnn", "nN....Nn", "N.BBBB.N", "N.BbbB.N", "N.BBBB.N", "nN....Nn", "nnnnnnnn", "........"],
  gift: ["..y..y..", "...yy...", "rrryrrr.", "rrryrrr.", "yyyyyyy.", "rrryrrr.", "rrryrrr.", "rrryrrr."],
  dove: ["........", "....ww..", "...wwwk.", "ww.wwwwy", ".wwwwww.", "..wwwww.", "...e....", "..e.e..."],
  rumor: ["........", ".wwwww..", "wkwkwkw.", "wwwwwww.", ".wwwww..", "..w.....", ".w..PPP.", "....PpP."],
  inspect: ["........", "..GGG...", ".G...G..", ".G.w.G..", ".G...G..", "..GGGn..", "......n.", ".......n"],
  // Side column
  undo: ["........", "..w.....", ".ww.....", "wwwwww..", ".ww...w.", "..w...w.", "......w.", "..wwww.."],
  pause: ["........", ".ww..ww.", ".ww..ww.", ".ww..ww.", ".ww..ww.", ".ww..ww.", ".ww..ww.", "........"],
  play: ["........", ".w......", ".www....", ".wwwww..", ".wwwwww.", ".wwwww..", ".www....", ".w......"],
  speed: ["........", "w...w...", "ww..ww..", "www.www.", "www.www.", "ww..ww..", "w...w...", "........"],
  stats: ["........", "......y.", "......y.", "...c..y.", "...c..y.", "l..c..y.", "l..c..y.", "wwwwwwww"],
  diplomacy: ["........", "aa....aa", "aaa..aaa", ".aaaaaa.", "..aaaa..", "...aa...", "........", "........"],
  war: ["w......w", ".w....w.", "..w..w..", "...ww...", "...ww...", "..n..n..", ".n....n.", "n......n"],
  love: ["........", ".mm.mm..", "mmmmmmm.", "mmmmmmm.", ".mmmmm..", "..mmm...", "...m....", "........"],
  plague: ["........", "..vvv...", ".vVvVv..", "vvvvvvv.", "vVvvvVv.", ".vvvvv..", "..vvv...", "........"],
  atlas: ["........", "ssssssss", "sSbbssSs", "sbbbsSss", "sbbsssbs", "sSssbbbs", "ssssssss", "........"],
  codex: ["........", ".nnnnnn.", ".nyyyyn.", ".nynnyn.", ".nyyyyn.", ".nynnyn.", ".nnnnnn.", "........"],
  save: ["........", ".bbbbbb.", ".bwwwwb.", ".bwwwwb.", ".bbbbbb.", ".bGGGGb.", ".bGkGGb.", ".bbbbbb."],
  settings: ["...GG...", ".G.GG.G.", "..GGGG..", "GGG..GGG", "GGG..GGG", "..GGGG..", ".G.GG.G.", "...GG..."],
  close: ["........", ".w....w.", "..w..w..", "...ww...", "...ww...", "..w..w..", ".w....w.", "........"],
  brush_circle: ["........", "..www...", ".wwwww..", ".wwwww..", ".wwwww..", "..www...", "........", "........"],
  brush_square: ["........", ".wwwww..", ".wwwww..", ".wwwww..", ".wwwww..", ".wwwww..", "........", "........"],
  brush_spray: ["........", ".w..w...", "...w..w.", ".w...w..", "..w.w...", "w...w.w.", "..w.....", "........"],
  sound_on: ["...w....", "..ww..c.", "wwww.c..", "wwww.c.c", "wwww.c.c", "wwww.c..", "..ww..c.", "...w...."],
  sound_off: ["...w....", "..ww....", "wwww.r.r", "wwww..r.", "wwww..r.", "wwww.r.r", "..ww....", "...w...."],
  star: ["...y....", "...y....", "..yYy...", "yyYYYyy.", ".yYYYy..", ".yy.yy..", ".y...y..", "........"],
};

for (const k of ["stonekin", "tidewrights", "greenfolk", "dunewalkers", "ashborn", "gloamkin", "mirefolk", "gildborn", "lumenari", "saltreavers", "cloudsworn", "vorsk", "xyl", "coreborn"]) ICONS[`folk_${k}`] = CREATURE_SPRITES[k][0];
ICONS.crown = ["........", "y..y..y.", "yy.y.yy.", "yyyyyyy.", "yrYyYry.", "yyyyyyy.", "YYYYYYY.", "........"];
ICONS.scroll = ["........", ".ssssss.", "sSwwwwS.", ".swkkws.", ".swwwws.", ".swkkws.", "sSwwwwS.", ".ssssss."];

// Animal class icons (shown in the Codex, the Divine Eye and on hover).
ICONS.cls_herbivore = ["........", ".....ll.", "...llll.", "..lleel.", ".lleell.", ".leell..", ".ne.....", "n......."];
ICONS.cls_predator = ["........", "rrrrrrr.", "rwrwrwr.", "rwrwrwr.", ".w.w.w..", "........", ".w.w.w..", "rwrwrwr."];
ICONS.cls_bird = ["........", "b.......", "bb....b.", ".bb..bb.", "..bbbb..", "...bb...", "...b....", "........"];
ICONS.cls_fish = ["........", "........", "c..ccc..", "cccccckc", "ccccccc.", "c..ccc..", "........", "........"];
ICONS.cls_insect = ["........", ".t...t..", "..t.t...", ".yyyyy..", "yykykyy.", ".yyyyy..", "..k.k...", "........"];
ICONS.cls_livestock = ["...n....", "..nNn...", ".nNNNn..", "nNsssNn.", ".NsnsN..", ".NsnsN..", ".NNNNN..", "........"];
ICONS.cls_fantasy = ["...p....", "...p....", "..pmp...", "ppmmmpp.", ".pmmmp..", ".pp.pp..", ".p...p..", "........"];
ICONS.camera = ["........", ".kk.....", "kkkkkkk.", "kwwkwwk.", "kwkkkwk.", "kwwkwwk.", "kkkkkkk.", "........"];
