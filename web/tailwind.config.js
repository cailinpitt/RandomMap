/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Same dark palette as chicagotransitalerts.app.
        gh: {
          canvas: '#0d1117',
          subtle: '#21262d',
          surface: '#161b22',
          border: '#30363d',
          muted: '#8b949e',
        },
        // The route: an old-atlas red.
        route: '#d9480f',
      },
      keyframes: {
        ping2: {
          '0%': { transform: 'scale(1)', opacity: '0.55' },
          '80%, 100%': { transform: 'scale(3.2)', opacity: '0' },
        },
      },
      animation: {
        ping2: 'ping2 2.2s cubic-bezier(0, 0, 0.2, 1) infinite',
      },
    },
  },
  plugins: [],
}
