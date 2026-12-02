import { Show } from '@clerk/nextjs';
import { LockKeyhole } from 'lucide-react';

import { buttonStyles, SignInAction, SiteHeader } from '@/components/ui.tsx';
import { DocumentList } from '@/components/document-list.tsx';
import { UploadPanel } from '@/components/upload-panel.tsx';

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl px-4 pt-14 pb-16 sm:px-6 sm:pt-24">
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight text-balance sm:text-[2rem]">
          Ask questions about any PDF
        </h1>
        <p className="mt-3 text-[1.0625rem] leading-7 text-pretty text-ink-muted">
          Upload a document and get answers that cite the pages they come from,
          so every claim is easy to check.
        </p>
        <div className="mt-8">
          <Show when="signed-in" fallback={<SignInPrompt />}>
            <UploadPanel />
            <div className="mt-12">
              <DocumentList />
            </div>
          </Show>
        </div>
      </main>
    </>
  );
}

/** Takes the upload area's place, at the same size, until the visitor signs in. */
function SignInPrompt() {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center rounded-surface border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
      <span
        className="flex size-11 items-center justify-center rounded-full bg-tint text-ink-soft"
        aria-hidden
      >
        <LockKeyhole className="size-5" strokeWidth={1.75} />
      </span>
      <p className="mt-4 font-medium">Sign in to upload a PDF</p>
      <p className="mt-1 max-w-xs text-sm text-pretty text-ink-muted">
        Your documents and questions are visible only to you.
      </p>
      <div className="mt-5">
        <SignInAction className={buttonStyles.primary} />
      </div>
    </div>
  );
}
