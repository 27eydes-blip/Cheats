import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Native iOS shell (Capacitor). Placeholder identity until the App Store listing exists.
 *   npm run build && npx cap sync ios && npx cap open ios   (on a Mac with Xcode)
 * Nothing is submitted anywhere from this repo.
 */
const config: CapacitorConfig = {
  appId: 'com.gleyde.hiverush',
  appName: 'Hive Rush',
  webDir: 'dist',
  ios: {
    // the page handles the notch and home bar itself (viewport-fit=cover + env(safe-area-inset-*))
    contentInset: 'never',
    backgroundColor: '#0a0300',
    // the game scrolls nothing
    scrollEnabled: false,
    limitsNavigationsToAppBoundDomains: true,
  },
  plugins: {
    Haptics: {},
  },
};

export default config;
