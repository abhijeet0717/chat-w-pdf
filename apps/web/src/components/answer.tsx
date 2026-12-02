'use client';

import type { ChatSource } from '@chat-w-pdf/shared/api';
import { X } from 'lucide-react';
import {
  Children,
  createContext,
  use,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { splitCitations, type Citation } from '@/lib/citations.ts';

const markStyles =
  'rounded-mark px-1 py-px text-[0.8125rem] font-medium tabular-nums whitespace-nowrap';

interface CitationContextValue {
  pages: ReadonlySet<number>;
  openPage: (page: number) => void;
}

const CitationContext = createContext<CitationContextValue>({
  pages: new Set(),
  openPage: () => undefined,
});

function CitationMark({ citation }: { citation: Citation }) {
  const { pages, openPage } = use(CitationContext);
  const target = citation.pages.find((page) => pages.has(page));

  if (target === undefined) {
    return (
      <span
        className={`${markStyles} bg-tint text-ink-soft`}
        title="This page isn’t among the excerpts used for this answer."
      >
        {citation.label}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`${markStyles} bg-mark text-ink transition-colors hover:bg-mark-hover`}
      onClick={() => {
        openPage(target);
      }}
      aria-label={`Show the excerpt from page ${target}`}
    >
      {citation.label}
    </button>
  );
}

/** Replaces "(p. 12)" in text children with clickable citation marks. */
function WithCitations({ children }: { children?: ReactNode }) {
  return Children.map(children, (child) =>
    typeof child === 'string'
      ? splitCitations(child).map((part, index) =>
          typeof part === 'string' ? (
            part
          ) : (
            <CitationMark key={index} citation={part} />
          ),
        )
      : child,
  );
}

const components: Components = {
  p: ({ node: _node, children, ...props }) => (
    <p {...props}>
      <WithCitations>{children}</WithCitations>
    </p>
  ),
  li: ({ node: _node, children, ...props }) => (
    <li {...props}>
      <WithCitations>{children}</WithCitations>
    </li>
  ),
  td: ({ node: _node, children, ...props }) => (
    <td {...props}>
      <WithCitations>{children}</WithCitations>
    </td>
  ),
  strong: ({ node: _node, children, ...props }) => (
    <strong {...props}>
      <WithCitations>{children}</WithCitations>
    </strong>
  ),
  em: ({ node: _node, children, ...props }) => (
    <em {...props}>
      <WithCitations>{children}</WithCitations>
    </em>
  ),
  a: ({ node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noopener noreferrer" />
  ),
};

export function AnswerText({
  text,
  sources,
  onOpenPage,
}: {
  text: string;
  sources: readonly ChatSource[];
  onOpenPage: (page: number) => void;
}) {
  const pages = new Set(sources.map((source) => source.page));
  return (
    <CitationContext value={{ pages, openPage: onOpenPage }}>
      <div className="answer">
        <Markdown remarkPlugins={[remarkGfm]} components={components}>
          {text}
        </Markdown>
      </div>
    </CitationContext>
  );
}

/** Page chips for the excerpts an answer used, and the excerpt of the open page. */
export function Sources({
  sources,
  openPage,
  onOpenPage,
}: {
  sources: readonly ChatSource[];
  openPage: number | undefined;
  onOpenPage: (page: number | undefined) => void;
}) {
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const pages = [...new Set(sources.map((source) => source.page))].sort(
    (a, b) => a - b,
  );
  const excerpts = sources
    .filter((source) => source.page === openPage)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);

  // Bring the excerpt into view, e.g. after clicking a citation further up.
  useEffect(() => {
    if (openPage !== undefined) {
      const reduceMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      panelRef.current?.scrollIntoView({
        block: 'nearest',
        behavior: reduceMotion ? 'auto' : 'smooth',
      });
    }
  }, [openPage]);

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm text-ink-muted">Sources</span>
        {pages.map((page) => {
          const open = page === openPage;
          return (
            <button
              key={page}
              type="button"
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
              onClick={() => {
                onOpenPage(open ? undefined : page);
              }}
              className={`${markStyles} transition-colors ${
                open
                  ? 'bg-mark-hover text-ink ring-1 ring-mark-line ring-inset'
                  : 'bg-mark-soft text-ink-soft hover:bg-mark'
              }`}
            >
              p. {page}
            </button>
          );
        })}
      </div>

      {openPage !== undefined && excerpts.length > 0 && (
        <div
          id={panelId}
          ref={panelRef}
          className="mt-3 scroll-mt-20 scroll-mb-40 animate-enter rounded-surface border border-line bg-surface motion-reduce:animate-none"
        >
          <div className="flex items-center justify-between border-b border-line py-1.5 pr-1.5 pl-4">
            <h3 className="text-sm font-medium">Page {openPage}</h3>
            <button
              type="button"
              onClick={() => {
                onOpenPage(undefined);
              }}
              className="flex size-8 items-center justify-center rounded-control text-ink-muted hover:bg-tint hover:text-ink"
              aria-label="Close excerpt"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <div className="divide-y divide-line">
            {excerpts.map((excerpt) => (
              <blockquote
                key={excerpt.chunkIndex}
                className="px-4 py-3 font-serif text-[0.9375rem] leading-7 whitespace-pre-line text-ink-soft"
              >
                {excerpt.text}
              </blockquote>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
