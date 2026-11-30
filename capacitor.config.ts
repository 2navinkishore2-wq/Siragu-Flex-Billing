import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.siragu.flexbilling',
  appName: 'Siragu Flex Billing',
  webDir: 'dist',
  // Pinned so the WebView origin never changes between launches: Firebase Auth
  // restores the signed-in user from localStorage, which is per-origin.
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    SplashScreen: {
      // The in-app animated splash is authoritative; the native one only
      // covers the cold-start gap so the user never sees a blank screen.
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: '#F0F9FF',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#F0F9FF',
    },
  },
};

export default config;
