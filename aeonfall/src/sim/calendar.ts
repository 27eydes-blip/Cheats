/**
 * World calendar. The history year (elections, ages, wars, chronicle dates) is 1200 ticks
 * (40 s at ×1); TICKS_PER_SEASON is its quarter and stays a bookkeeping cadence.
 *
 * The weather runs on its own, much slower clock: one season lasts SEASON_TICKS (100 s at ×1)
 * and the whole climate cycle CLIMATE_TICKS, so snow, autumn leaves and dry spells linger.
 */
export const TICKS_PER_SEASON = 300;
export const TICKS_PER_YEAR = TICKS_PER_SEASON * 4;
export const SEASON_TICKS = 3000;
export const CLIMATE_TICKS = SEASON_TICKS * 4;

/** Weather season 0..3 (Bloomtide, Highsun, Emberfall, Frostwane) at a tick. */
export function seasonOf(tick: number): number {
  return Math.floor((((tick % CLIMATE_TICKS) + CLIMATE_TICKS) % CLIMATE_TICKS) / SEASON_TICKS);
}
export const SEASONS = ["Bloomtide", "Highsun", "Emberfall", "Frostwane"] as const;

export function calendar(tick: number) {
  const year = Math.floor(tick / TICKS_PER_YEAR) + 1;
  const season = seasonOf(tick);
  return { year, season, seasonName: SEASONS[season] };
}
