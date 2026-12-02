import { ClerkProvider } from '@clerk/nextjs';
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

/** Clerk's sign-in and account screens, in the app's colours and shapes. */
const appearance = {
  variables: {
    colorPrimary: '#1c1917',
    colorPrimaryForeground: '#faf8f5',
    colorForeground: '#1c1917',
    colorMutedForeground: '#625b55',
    colorBackground: '#ffffff',
    colorInput: '#ffffff',
    colorInputForeground: '#1c1917',
    colorBorder: '#d6d1ca',
    colorRing: '#1c1917',
    colorDanger: '#b42318',
    colorModalBackdrop: 'rgb(28 25 23 / 0.4)',
    borderRadius: '8px',
    fontFamily: 'inherit',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider appearance={appearance}>{children}</ClerkProvider>
      </body>
    </html>
  );
}
