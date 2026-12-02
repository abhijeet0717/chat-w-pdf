import Link from 'next/link';
import type { ReactNode } from 'react';

const button =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-control px-4 text-sm font-medium transition-[background-color,transform] duration-100 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40';

export const buttonStyles = {
  primary: `${button} bg-ink text-paper hover:bg-ink-soft`,
  secondary: `${button} border border-line-strong bg-surface text-ink hover:bg-tint`,
};

/** Product name with the highlighter mark that runs through the interface. */
export function Wordmark() {
  return (
    <Link
      href="/"
      className="shrink-0 rounded-mark text-[0.9375rem] font-semibold tracking-tight"
    >
      chat-w-
      <span className="bg-linear-to-b from-transparent from-55% to-mark to-55% px-px">
        pdf
      </span>
    </Link>
  );
}

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper">
      <div className="flex h-14 items-center gap-4 px-4 sm:px-6">
        <Wordmark />
        {children}
      </div>
    </header>
  );
}

/** A centred message for states that replace the main content. */
export function Notice({
  icon,
  title,
  children,
  actions,
  tone = 'neutral',
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  tone?: 'neutral' | 'danger';
}) {
  return (
    <div className="mx-auto max-w-md px-4 pt-20 text-center sm:pt-28">
      <div
        className={`mx-auto flex size-11 items-center justify-center rounded-full ${
          tone === 'danger'
            ? 'bg-danger-soft text-danger'
            : 'bg-tint text-ink-soft'
        }`}
        aria-hidden
      >
        {icon}
      </div>
      <h1 className="mt-4 text-lg font-semibold tracking-tight text-balance">
        {title}
      </h1>
      {children && (
        <div className="mt-2 leading-7 text-pretty text-ink-muted">
          {children}
        </div>
      )}
      {actions && (
        <div className="mt-6 flex justify-center gap-2">{actions}</div>
      )}
    </div>
  );
}
