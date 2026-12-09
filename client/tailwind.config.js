/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        navy: {
          950: '#0B131E',
          900: '#0F2942',
          800: '#163756',
        },
        emeraldBrand: {
          600: '#0D7A5F',
          500: '#149A79',
          400: '#22B08B',
        },
        saffron: {
          600: '#C47B1B',
          500: '#E5A23C',
        },
        crimson: {
          600: '#C0362C',
          500: '#E8594F',
        },
      },
    },
  },
  plugins: [],
};
