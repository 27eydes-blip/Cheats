/**
 * The rival roster: five personalities with their racing traits and their lines.
 * Order matches RIVAL_LOOKS / RIVAL_TRAILS in render/sprites.ts.
 */
export interface RivalDef {
  name: string;
  /** one-liner for the pre-race card */
  phrase: string;
  /** post-race: said when they beat you / when you beat them */
  taunt: string;
  respect: string;
  /** cruise pace multiplier */
  pace: number;
  /** speed response time (s): TANK is slow to get going */
  accel: number;
  /** chance to see and dodge a hazard */
  dodge: number;
  /** wobbles per second (a human mistake: a moment of bad line) */
  mistake: number;
  /** chance to take a fork's shortcut */
  risk: number;
  /** boosts per second and their length (s) */
  boostRate: number;
  boostLen: number;
  /** blocks you when you are close behind */
  blocks: boolean;
  /** hazards barely slow it */
  unstoppable: boolean;
  /** line quality: how tightly it follows its target (spring stiffness) */
  line: number;
  /** goes for pollen and rings */
  greedy: number;
}

export const ROSTER: RivalDef[] = [
  { name: 'VEX', phrase: 'OUTTA MY AIR.', taunt: 'TOO SLOW, FLOWER.', respect: '...NOT BAD. FOR A HONEYBEE.', pace: 1.315, accel: 0.4, dodge: 0.75, mistake: 0.05, risk: 0.4, boostRate: 0.12, boostLen: 1.4, blocks: true, unstoppable: false, line: 7, greedy: 0.3 },
  { name: 'TANK', phrase: 'SLOW START. NO STOP.', taunt: 'STEAMROLLED!', respect: 'YOU HIT LIKE A TRUCK, KID.', pace: 1.33, accel: 2.6, dodge: 0.2, mistake: 0.02, risk: 0.1, boostRate: 0.05, boostLen: 2.5, blocks: false, unstoppable: true, line: 3, greedy: 0.1 },
  { name: 'JINX', phrase: 'RULES ARE SUGGESTIONS!', taunt: 'SHORTCUTS, SWEETIE!', respect: 'OK OK, YOU GOT ME.', pace: 1.17, accel: 0.5, dodge: 0.65, mistake: 0.1, risk: 0.9, boostRate: 0.1, boostLen: 1.2, blocks: false, unstoppable: false, line: 6, greedy: 0.6 },
  { name: 'RONIN', phrase: 'ONE LINE. NO WASTE.', taunt: 'YOUR LINE WAS UGLY.', respect: 'A CLEAN RACE. RESPECT.', pace: 1.31, accel: 0.5, dodge: 0.95, mistake: 0.0, risk: 0.0, boostRate: 0.08, boostLen: 1.6, blocks: false, unstoppable: false, line: 9, greedy: 0.5 },
  { name: 'GLITCH', phrase: 'BZZT. RECALCULATING.', taunt: 'ERROR: YOU LOST.', respect: 'SYSTEM... IMPRESSED.', pace: 1.22, accel: 0.25, dodge: 0.7, mistake: 0.12, risk: 0.5, boostRate: 0.35, boostLen: 0.7, blocks: false, unstoppable: false, line: 12, greedy: 0.3 },
];

const BASE = ROSTER.slice();
/** the royal-league newcomers (Run 5) */
export const EXTRA_ROSTER: Record<string, RivalDef> = {
  WRAITH: { name: 'WRAITH', phrase: 'YOU WON\'T HEAR ME.', taunt: 'BOO.', respect: 'YOU SAW ME COMING. IMPRESSIVE.', pace: 1.3, accel: 0.4, dodge: 0.95, mistake: 0.02, risk: 0.6, boostRate: 0.1, boostLen: 1.4, blocks: false, unstoppable: false, line: 11, greedy: 0.3 },
  NOVA: { name: 'NOVA', phrase: 'TRY TO KEEP UP.', taunt: 'BLINDED BY THE LIGHT?', respect: 'YOU BURN BRIGHT TOO.', pace: 1.32, accel: 0.3, dodge: 0.7, mistake: 0.05, risk: 0.3, boostRate: 0.2, boostLen: 1.2, blocks: true, unstoppable: false, line: 8, greedy: 0.5 },
  AURA: { name: 'AURA', phrase: 'THE CROWN IS NOT FOR YOU.', taunt: 'KNEEL.', respect: '...THE JELLY CHOSE WELL.', pace: 1.34, accel: 0.4, dodge: 0.97, mistake: 0.0, risk: 0.5, boostRate: 0.12, boostLen: 1.6, blocks: true, unstoppable: true, line: 12, greedy: 0.4 },
};

/** Put a career field on the grid (names in slot order). Race AI, pace curves and the HUD follow. */
export function useField(names: readonly string[]): void {
  for (let i = 0; i < BASE.length; i++) ROSTER[i] = BASE.find((b) => b.name === names[i]) ?? EXTRA_ROSTER[names[i] ?? ''] ?? BASE[i]!;
}
/** Back to the classic five (Free Race, training). */
export function resetField(): void {
  for (let i = 0; i < BASE.length; i++) ROSTER[i] = BASE[i]!;
}

/**
 * Each rival's pace through the race (multiplier on their base pace, about 1 on average), so the
 * pack strings out and passing is earned (Run 3): VEX goes out hard and fades, TANK winds up and
 * is strongest late, JINX is middling and lives off shortcuts, RONIN is metronome-steady,
 * GLITCH runs in bursts. `p` is race progress 0..1, `t` the race clock (s).
 */
export function paceCurve(i: number, p: number, t: number): number {
  const q = p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p);
  switch (ROSTER[i]?.name) {
    case 'VEX':
      return 1.045 - 0.08 * q;
    case 'TANK':
      return 0.93 + 0.15 * q;
    case 'JINX':
      return 0.985;
    case 'RONIN':
      return 1;
    case 'GLITCH': {
      // a 2.6 s burst every 8.5 s, eased in and out
      const ph = (t % 8.5) / 8.5;
      const b = ph < 0.3 ? Math.sin((ph / 0.3) * Math.PI) : 0;
      return 0.955 + 0.16 * b;
    }
    default:
      return 1;
  }
}
