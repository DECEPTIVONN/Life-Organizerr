import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.plannerextraordinario.app',
  appName: 'Life Organizer',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_planner',
      iconColor: '#f97316',
      presentationOptions: ['badge', 'sound', 'banner', 'list']
    }
  }
};

export default config;
