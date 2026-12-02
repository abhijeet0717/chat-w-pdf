import { FileQuestion } from 'lucide-react';
import Link from 'next/link';

import { buttonStyles, Notice, SiteHeader } from '@/components/ui.tsx';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main>
        <Notice
          icon={<FileQuestion className="size-5" aria-hidden />}
          title="Page not found"
          actions={
            <Link href="/" className={buttonStyles.primary}>
              Upload a PDF
            </Link>
          }
        >
          This page doesn’t exist.
        </Notice>
      </main>
    </>
  );
}
