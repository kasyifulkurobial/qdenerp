import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import { createVuetify, type ThemeDefinition } from 'vuetify';

const businessDarkTheme: ThemeDefinition = {
  dark: true,
  colors: {
    background: '#0B0F19',
    surface: '#111827',
    'surface-variant': '#1F2937',
    primary: '#0D9488', // Emerald Teal
    'primary-darken-1': '#0F766E',
    secondary: '#38BDF8', // Sky Blue
    'secondary-darken-1': '#0284C7',
    accent: '#F59E0B', // Amber
    error: '#EF4444',
    info: '#3B82F6',
    success: '#10B981',
    warning: '#F59E0B',
  },
};

const businessLightTheme: ThemeDefinition = {
  dark: false,
  colors: {
    background: '#F8FAFC',
    surface: '#FFFFFF',
    'surface-variant': '#F1F5F9',
    primary: '#0D9488',
    'primary-darken-1': '#0F766E',
    secondary: '#0284C7',
    'secondary-darken-1': '#0369A1',
    accent: '#D97706',
    error: '#DC2626',
    info: '#2563EB',
    success: '#059669',
    warning: '#D97706',
  },
};

export default createVuetify({
  theme: {
    defaultTheme: 'businessDarkTheme',
    themes: {
      businessDarkTheme,
      businessLightTheme,
    },
  },
});
