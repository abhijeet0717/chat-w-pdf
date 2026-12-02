import { Show, SignInButton, UserButton } from '@clerk/nextjs';
import Link from 'next/link';
import type { ReactNode } from 'react';

const button =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control text-sm font-medium transition-[background-color,transform] duration-100 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40';
const primary = 'bg-ink text-paper hover:bg-ink-soft';
const secondary = 'border border-line-strong bg-surface text-ink hover:bg-tint';
const danger = 'bg-danger text-white hover:bg-danger/90';

export const buttonStyles = {
  primary: `${button} h-10 px-4 ${primary}`,
  secondary: `${button} h-10 px-4 ${secondary}`,
  /** Smaller, for the 56px header bar and inside list rows. */
  secondarySmall: `${button} h-9 px-3 ${secondary}`,
  dangerSmall: `${button} h-9 px-3 ${danger}`,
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

/** Opens Clerk's sign-in dialog, which also offers to create an account. */
export function SignInAction({ className }: { className: string }) {
  return (
    <SignInButton mode="modal">
      <button type="button" className={className}>
        Sign in
      </button>
    </SignInButton>
  );
}

/**
 * The top bar. `children` sits after the wordmark and may grow; `actions` sit at
 * the right, before the account menu.
 */
export function SiteHeader({
  children,
  actions,
}: {
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper">
      <div className="flex h-14 items-center gap-4 px-4 sm:px-6">
        <Wordmark />
        {children}
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {actions}
          <Show
            when="signed-in"
            fallback={<SignInAction className={buttonStyles.secondarySmall} />}
          >
            {/* Fixed size, so the header doesn't shift while the avatar loads. */}
            <div className="flex size-8 items-center justify-center">
              <UserButton />
            </div>
          </Show>
        </div>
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
