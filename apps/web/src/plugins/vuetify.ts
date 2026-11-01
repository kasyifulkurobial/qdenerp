import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import { createVuetify, type ThemeDefinition } from 'vuetify';

/**
 * Sage & Charcoal theme (Qdencraft palette). `primary` is the accessible deep sage (white text 5.1:1); the brand Sage #8FAF9D is
 * exposed as `brand` for marks and indicators. Status colours are the darkened, AA-compliant values from tokens.css.
 */
const sageIvoryTheme: ThemeDefinition = {
  dark: false,
  colors: {
    background: '#F5F7F3',
    surface: '#FFFFFF',
    'surface-variant': '#F4F7F5',
    'on-surface-variant': '#1F2926',
    'on-surface': '#1F2926',
    'on-background': '#1F2926',
    primary: '#567564',
    'primary-darken-1': '#4A6658',
    brand: '#8FAF9D',
    secondary: '#1F2926',
    'secondary-darken-1': '#141B19',
    accent: '#8A6420',
    error: '#A84848',
    info: '#3A6E8C',
    success: '#2F7050',
    warning: '#8A6420',
  },
  variables: {
    'border-color': '#79A88B',
    'high-emphasis-opacity': 1,
    'medium-emphasis-opacity': 0.78,
  },
};

const field = { variant: 'outlined', density: 'comfortable', color: 'primary' } as const;

export default createVuetify({
  theme: {
    defaultTheme: 'sageIvoryTheme',
    themes: {
      sageIvoryTheme,
    },
  },
  defaults: {
    VBtn: { rounded: 'md' },
    VTextField: field,
    VTextarea: field,
    VSelect: field,
    VAutocomplete: field,
    VCombobox: field,
    VFileInput: field,
    VCard: { elevation: 0, rounded: 'lg' },
    VTooltip: { location: 'bottom', openDelay: 350 },
    VMenu: { offset: 4 },
    VAlert: { rounded: 'md' },
    VChip: { rounded: 'md' },
  },
});
