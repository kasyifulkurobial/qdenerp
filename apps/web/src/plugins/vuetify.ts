import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import { createVuetify, type ThemeDefinition } from 'vuetify';

/**
 * Azure & Navy theme: one action colour (`primary`, white text 5.8:1) for every module. Status colours are the AA-compliant
 * values from tokens.css; `info` is neutral slate so it never competes with the action colour.
 */
const azureNavyTheme: ThemeDefinition = {
  dark: false,
  colors: {
    background: '#F5F7FB',
    surface: '#FFFFFF',
    'surface-variant': '#F0F3F9',
    'on-surface-variant': '#0E1B33',
    'on-surface': '#0E1B33',
    'on-background': '#0E1B33',
    primary: '#1664C0',
    'primary-darken-1': '#0F4F9C',
    brand: '#1664C0',
    secondary: '#0E1B33',
    'secondary-darken-1': '#0A1224',
    accent: '#8A5A00',
    error: '#B3261E',
    info: '#475569',
    success: '#1B7048',
    warning: '#8A5A00',
  },
  variables: {
    'border-color': '#BFC9DA',
    'high-emphasis-opacity': 1,
    'medium-emphasis-opacity': 0.78,
  },
};

const field = { variant: 'outlined', density: 'comfortable', color: 'primary' } as const;

export default createVuetify({
  theme: {
    defaultTheme: 'azureNavyTheme',
    themes: {
      azureNavyTheme,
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
