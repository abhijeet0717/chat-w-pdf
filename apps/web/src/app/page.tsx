import { SiteHeader } from '@/components/ui.tsx';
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
          <UploadPanel />
        </div>
      </main>
    </>
  );
}
