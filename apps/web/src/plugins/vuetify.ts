import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import { createVuetify, type ThemeDefinition } from 'vuetify';

/**
 * Sage & Ivory theme. `primary` is the accessible action sage (white text 5.0:1); the brand Primary Sage #79A88B is
 * exposed as `brand` for marks and indicators. Status colours are the darkened, AA-compliant values from tokens.css.
 */
const sageIvoryTheme: ThemeDefinition = {
  dark: false,
  colors: {
    background: '#FAFAF6',
    surface: '#FFFFFF',
    'surface-variant': '#F2F6F0',
    'on-surface-variant': '#344C40',
    'on-surface': '#344C40',
    'on-background': '#344C40',
    primary: '#50785F',
    'primary-darken-1': '#446B53',
    brand: '#79A88B',
    secondary: '#344C40',
    'secondary-darken-1': '#26372E',
    accent: '#8A6420',
    error: '#A84848',
    info: '#3A6E8C',
    success: '#2F7050',
    warning: '#8A6420',
  },
  variables: {
    'border-color': '#344C40',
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
