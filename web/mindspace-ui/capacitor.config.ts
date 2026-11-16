import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.mindspace.mobile',
  appName: 'Mindspace',
  webDir: 'dist/mindspace-ui/browser',
  android: {
    allowMixedContent: false
  },
  server: {
    androidScheme: 'https'
  },
  plugins: {
    Keyboard: {
      resize: 'native'
    },
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#1e1e1e',
      showSpinner: false
    }
  }
};

export default config;
