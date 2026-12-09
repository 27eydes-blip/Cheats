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
  { name: 'VEX', phrase: 'OUTTA MY AIR.', taunt: 'TOO SLOW, FLOWER.', respect: '...NOT BAD. FOR A HONEYBEE.', pace: 1.32, accel: 0.4, dodge: 0.75, mistake: 0.05, risk: 0.4, boostRate: 0.12, boostLen: 1.4, blocks: true, unstoppable: false, line: 7, greedy: 0.3 },
  { name: 'TANK', phrase: 'SLOW START. NO STOP.', taunt: 'STEAMROLLED!', respect: 'YOU HIT LIKE A TRUCK, KID.', pace: 1.36, accel: 2.6, dodge: 0.2, mistake: 0.02, risk: 0.1, boostRate: 0.05, boostLen: 2.5, blocks: false, unstoppable: true, line: 3, greedy: 0.1 },
  { name: 'JINX', phrase: 'RULES ARE SUGGESTIONS!', taunt: 'SHORTCUTS, SWEETIE!', respect: 'OK OK, YOU GOT ME.', pace: 1.25, accel: 0.5, dodge: 0.65, mistake: 0.1, risk: 0.9, boostRate: 0.1, boostLen: 1.2, blocks: false, unstoppable: false, line: 6, greedy: 0.6 },
  { name: 'RONIN', phrase: 'ONE LINE. NO WASTE.', taunt: 'YOUR LINE WAS UGLY.', respect: 'A CLEAN RACE. RESPECT.', pace: 1.34, accel: 0.5, dodge: 0.95, mistake: 0.0, risk: 0.0, boostRate: 0.08, boostLen: 1.6, blocks: false, unstoppable: false, line: 9, greedy: 0.5 },
  { name: 'GLITCH', phrase: 'BZZT. RECALCULATING.', taunt: 'ERROR: YOU LOST.', respect: 'SYSTEM... IMPRESSED.', pace: 1.25, accel: 0.25, dodge: 0.7, mistake: 0.12, risk: 0.5, boostRate: 0.35, boostLen: 0.7, blocks: false, unstoppable: false, line: 12, greedy: 0.3 },
];
