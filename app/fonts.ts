// Fonts are served from this site, not Google: no third-party request, no render-blocking
// stylesheet, and the CSP can stay 'self'. Files from Fontsource (SIL Open Font License).
import localFont from 'next/font/local';

export const display = localFont({
  src: [
    { path: './fonts/big-shoulders-display-latin-600-normal.woff2', weight: '600' },
    { path: './fonts/big-shoulders-display-latin-700-normal.woff2', weight: '700' },
    { path: './fonts/big-shoulders-display-latin-800-normal.woff2', weight: '800' },
    { path: './fonts/big-shoulders-display-latin-900-normal.woff2', weight: '900' },
  ],
  variable: '--font-display',
  display: 'swap',
  fallback: ['Arial Narrow', 'Impact', 'sans-serif'],
});

export const text = localFont({
  src: [
    { path: './fonts/archivo-latin-400-normal.woff2', weight: '400' },
    { path: './fonts/archivo-latin-500-normal.woff2', weight: '500' },
    { path: './fonts/archivo-latin-600-normal.woff2', weight: '600' },
    { path: './fonts/archivo-latin-700-normal.woff2', weight: '700' },
  ],
  variable: '--font-text',
  display: 'swap',
  fallback: ['Segoe UI', 'system-ui', 'sans-serif'],
});
