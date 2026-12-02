import { DocumentWorkspace } from '@/components/document-workspace.tsx';

export default async function DocumentPage({
  params,
}: PageProps<'/documents/[documentId]'>) {
  const { documentId } = await params;
  return <DocumentWorkspace documentId={documentId} />;
}
