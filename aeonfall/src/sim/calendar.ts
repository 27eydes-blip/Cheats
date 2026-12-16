/** World calendar. 1 year = 4 seasons = 1200 ticks (40 s at ×1). */
export const TICKS_PER_SEASON = 300;
export const TICKS_PER_YEAR = TICKS_PER_SEASON * 4;
export const SEASONS = ["Bloomtide", "Highsun", "Emberfall", "Frostwane"] as const;

export function calendar(tick: number) {
  const year = Math.floor(tick / TICKS_PER_YEAR) + 1;
  const season = Math.floor((tick % TICKS_PER_YEAR) / TICKS_PER_SEASON);
  return { year, season, seasonName: SEASONS[season] };
}
