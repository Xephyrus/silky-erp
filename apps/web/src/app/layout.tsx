import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Source_Sans_3, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '../features/auth/auth-provider';
import { LocaleProvider } from '../features/i18n/locale-provider';
import { ThemeProvider } from '../components/theme-provider';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

const sans = Source_Sans_3({
  subsets: ['latin'],
  variable: '--font-silky-sans',
  display: 'swap',
  // Avoid size-adjust overrides that soften mixed CJK/Latin metrics.
  adjustFontFallback: false,
});

const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-silky-mono',
  display: 'swap',
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: {
    default: 'Silky ERP',
    template: '%s · Silky ERP',
  },
  description: 'Silky ERP — organization, HR, inventory, purchase, sales & lite finance',
  applicationName: 'Silky ERP',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" className={`${sans.variable} ${mono.variable}`}>
      {/* CSS vars only — do not apply sans.className or Source Sans overrides PingFang. */}
      <body>
        <ThemeProvider>
          <LocaleProvider>
            <AuthProvider>{children}</AuthProvider>
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
