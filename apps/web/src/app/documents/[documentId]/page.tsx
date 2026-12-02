import { Show } from '@clerk/nextjs';
import { LockKeyhole } from 'lucide-react';

import { DocumentWorkspace } from '@/components/document-workspace.tsx';
import {
  buttonStyles,
  Notice,
  SignInAction,
  SiteHeader,
} from '@/components/ui.tsx';

// Typed by hand rather than with Next's generated PageProps, so linting a fresh
// checkout doesn't depend on `next typegen` having run first.
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = await params;
  return (
    <Show when="signed-in" fallback={<SignedOut />}>
      <DocumentWorkspace documentId={documentId} />
    </Show>
  );
}

function SignedOut() {
  return (
    <>
      <SiteHeader />
      <main>
        <Notice
          icon={<LockKeyhole className="size-5" aria-hidden />}
          title="Sign in to open this document"
          actions={<SignInAction className={buttonStyles.primary} />}
        >
          Documents are visible only to the account that uploaded them.
        </Notice>
      </main>
    </>
  );
}
