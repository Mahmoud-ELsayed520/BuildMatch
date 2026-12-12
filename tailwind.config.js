/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        foundation: {
          text: '#0F172A',
          surface: '#FFFFFF',
          primary: '#1E3A8A',
          accent: '#D97706',
          'accent-text': '#92400E',
          background: '#F8FAFC',
          border: '#E2E8F0',
          pending: '#64748B',
          active: '#2563EB',
          success: '#16A34A',
          danger: '#DC2626',
          secondary: '#475569',
          'success-text': '#166534',
          'review-text': '#92400E',
          'success-tint': '#F0FDF4',
          'review-tint': '#FFFBEB',
          'active-tint': '#EFF6FF',
          'danger-tint': '#FEF2F2',
        },
        brand: {
          50: '#f0f7ff',
          100: '#e0effe',
          200: '#b9dffe',
          300: '#7cc4fd',
          400: '#36a6fa',
          500: '#0c87eb',
          600: '#026bc9',
          700: '#0355a2',
          800: '#074885',
          900: '#0c3d6e',
        },
        construction: {
          amber: '#f59e0b',
          stone: '#78716c',
          slate: '#334155',
        },
      },
      fontFamily: {
        sans: ['Cairo', 'Inter', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
