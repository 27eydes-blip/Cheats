import { settings } from "../core/store";

/** Short vibration feedback, if the device supports it and the user has not turned it off. */
export function buzz(pattern: number | number[] = 12): void {
  if (!settings().haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Some browsers throw if called without a user gesture; feedback is optional.
  }
}

export const haptic = {
  tap: () => buzz(10),
  choose: () => buzz(18),
  placed: () => buzz([20, 40, 30]),
  warn: () => buzz([40, 30, 40]),
};
