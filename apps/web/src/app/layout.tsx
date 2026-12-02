import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'chat-w-pdf', template: '%s · chat-w-pdf' },
  description:
    'Upload a PDF and ask questions about it. Answers cite the pages they come from.',
};

export const viewport: Viewport = {
  themeColor: '#faf8f5',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
