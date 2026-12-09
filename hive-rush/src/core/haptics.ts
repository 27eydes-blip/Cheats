/**
 * Haptics through Capacitor Haptics when the game runs in the native shell; a no-op on the web.
 * Toggleable from Settings.
 */
type Style = 'LIGHT' | 'MEDIUM' | 'HEAVY';
interface CapHaptics {
  impact(o: { style: Style }): Promise<void>;
  notification?(o: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }): Promise<void>;
}

function plugin(): CapHaptics | null {
  const cap = (globalThis as unknown as { Capacitor?: { Plugins?: { Haptics?: CapHaptics }; isNativePlatform?: () => boolean } }).Capacitor;
  return cap?.Plugins?.Haptics ?? null;
}

export const haptics = {
  enabled: true,
  tick(): void {
    this.impact('LIGHT');
  },
  bump(): void {
    this.impact('MEDIUM');
  },
  thud(): void {
    this.impact('HEAVY');
  },
  impact(style: Style): void {
    if (!this.enabled) return;
    const h = plugin();
    if (!h) return;
    h.impact({ style }).catch(() => {});
  },
  success(): void {
    if (!this.enabled) return;
    plugin()?.notification?.({ type: 'SUCCESS' }).catch(() => {});
  },
};
