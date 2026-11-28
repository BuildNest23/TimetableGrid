import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.timetablegrid.app',
  appName: 'TimetableGrid',
  webDir: 'dist',
  android: {
    backgroundColor: '#1B4D3E',
    allowMixedContent: false
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#1B4D3E'
    },
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover'
    }
  }
};

export default config;
