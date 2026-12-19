/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#14213D', soft: '#2A3A5E', faint: '#E8ECF3' },
        paper: '#F5F6F8',
        rule: '#D9DEE6',
        muted: '#5B6577',
        marker: { DEFAULT: '#FFE14D', deep: '#E9C400', wash: '#FFF6C2' },
        ok: '#15803D',
        warn: '#B45309',
        bad: '#B42318',
      },
      fontFamily: {
        sans: ['"Schibsted Grotesk Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        // modular scale (1.25) for a calm hierarchy
        xs: ['0.8rem', { lineHeight: '1.15rem' }],
        sm: ['0.9rem', { lineHeight: '1.35rem' }],
        base: ['1rem', { lineHeight: '1.6rem' }],
        lg: ['1.25rem', { lineHeight: '1.8rem' }],
        xl: ['1.563rem', { lineHeight: '2.1rem' }],
        '2xl': ['1.953rem', { lineHeight: '2.4rem' }],
        '3xl': ['2.441rem', { lineHeight: '2.8rem' }],
        '4xl': ['3.052rem', { lineHeight: '3.3rem' }],
        '5xl': ['3.815rem', { lineHeight: '3.95rem' }],
      },
      maxWidth: { prose: '68ch' },
    },
  },
  plugins: [],
}
