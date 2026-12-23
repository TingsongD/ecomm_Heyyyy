import type { CapacitorConfig } from '@capacitor/cli';

// The store apps load the web build from inside the app (webDir) and talk to the hosted API at VITE_API_BASE.
// APP_ID is the store identity (bundle ID on iOS, package name on Android). Pick it once: it cannot change after the first upload.
const config: CapacitorConfig = {
  appId: process.env.APP_ID || 'com.robanka.wavelength',
  appName: 'Wavelength',
  webDir: 'dist',
  backgroundColor: '#202020',
  ios: { contentInset: 'never', scrollEnabled: true },
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#202020', showSpinner: false },
    // iOS replaced "alert" with these two: shown at the top of the screen, and kept in the notification list.
    PushNotifications: { presentationOptions: ['badge', 'sound', 'banner', 'list'] },
    // Light text on the status bar. The app draws under the bars and pads itself with the safe-area insets,
    // and this also moves the page up when the Android keyboard opens.
    SystemBars: { style: 'DARK', insetsHandling: 'native', initialViewportFitValueHint: 'cover' },
  },
};

export default config;
