import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import { createVuetify, type ThemeDefinition } from 'vuetify';

const sageIvoryTheme: ThemeDefinition = {
  dark: false,
  colors: {
    background: '#FAFAF6',
    surface: '#FFFFFF',
    'surface-variant': '#F2F6F0',
    primary: '#79A88B',
    'primary-darken-1': '#608D71',
    secondary: '#344C40',
    'secondary-darken-1': '#26372E',
    accent: '#B88636',
    error: '#C65E5E',
    info: '#4E88A8',
    success: '#438A65',
    warning: '#B88636',
  },
};

export default createVuetify({
  theme: {
    defaultTheme: 'sageIvoryTheme',
    themes: {
      sageIvoryTheme,
    },
  },
});
