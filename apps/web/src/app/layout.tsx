import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@silky/ui/styles.css';
import './globals.css';
import { AppShell } from '../components/app-shell';

export const metadata: Metadata = {
  title: 'Silky ERP',
  description: 'Silky ERP — organization, inventory, purchase & sales',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
