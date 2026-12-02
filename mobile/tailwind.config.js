/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        nexus: {
          DEFAULT: '#6C47FF',
          50:  '#F0ECFF',
          100: '#E1D9FF',
          200: '#C3B3FF',
          300: '#A48DFF',
          400: '#8666FF',
          500: '#6C47FF',
          600: '#5536CC',
          700: '#3F2899',
          800: '#2A1B66',
          900: '#150D33',
        },
        dark: {
          bg:      '#0A0A0F',
          surface: '#12121A',
          border:  '#1E1E2E',
          muted:   '#2A2A3E',
          text:    '#E8E8F0',
          subtext: '#8888A8',
        },
        light: {
          bg:      '#FFFFFF',
          surface: '#F5F5FA',
          border:  '#E8E8F0',
          muted:   '#D0D0E0',
          text:    '#0A0A0F',
          subtext: '#666680',
        },
      },
      fontFamily: {
        sans: ['System'],
      },
    },
  },
  darkMode: 'media',
  plugins: [],
};
