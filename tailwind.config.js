export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Fraunces"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        ink: {
          950: 'var(--ink-950)', 900: 'var(--ink-900)', 850: 'var(--ink-850)',
          800: 'var(--ink-800)', 700: 'var(--ink-700)', 600: 'var(--ink-600)', 500: 'var(--ink-500)',
        },
        accent: { 300: '#c4b5fd', 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed' },
        azure: { 400: '#60a5fa', 500: '#3b82f6' },
      },
    },
  },
  plugins: [],
};
