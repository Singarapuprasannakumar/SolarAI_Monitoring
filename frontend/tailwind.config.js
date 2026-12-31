/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        solar: {
          bg: '#071A2B',
          bgSecondary: '#0B2238',
          card: '#102C46',
          elevated: '#163750',
          amber: '#FFB000',
          yellow: '#FFC928',
          orange: '#F97316',
          border: '#D18A13',
          mutedBorder: '#38536B',
          text: '#F4F7FA',
          textSecondary: '#B8C7D9',
          textMuted: '#8296AA',
        },
        navy: {
          950: '#071A2B',
          900: '#0B2238',
          800: '#102C46',
          700: '#163750',
        },
      },
    },
  },
  plugins: [],
};
