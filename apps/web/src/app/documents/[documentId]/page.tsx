import { DocumentWorkspace } from '@/components/document-workspace.tsx';

// Typed by hand rather than with Next's generated PageProps, so linting a fresh
// checkout doesn't depend on `next typegen` having run first.
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = await params;
  return <DocumentWorkspace documentId={documentId} />;
}
