'use client';

import { ArrowUp, Square } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';

/** Matches the API's limit on question length. */
const MAX_LENGTH = 2_000;

export function Composer({
  busy,
  onSend,
  onStop,
}: {
  busy: boolean;
  onSend: (question: string) => void;
  onStop: () => void;
}) {
  const [value, setValue] = useState('');
  const textarea = useRef<HTMLTextAreaElement>(null);
  const question = value.trim();

  // Grow with the text, up to the max height, then scroll.
  useLayoutEffect(() => {
    const element = textarea.current;
    if (element) {
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
    }
  }, [value]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!question || busy) {
      return;
    }
    onSend(question);
    setValue('');
  }

  return (
    <form
      onSubmit={submit}
      className="flex items-end gap-2 rounded-surface border border-line-strong bg-surface p-2 shadow-[0_1px_2px_rgb(28_25_23/0.05),0_8px_24px_-12px_rgb(28_25_23/0.16)] transition-colors focus-within:border-ink"
    >
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <textarea
        ref={textarea}
        id="question"
        rows={1}
        maxLength={MAX_LENGTH}
        value={value}
        placeholder="Ask a question about this document"
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            // Send instead of inserting a new line; Shift+Enter adds one.
            event.preventDefault();
            submit();
          }
        }}
        className="max-h-48 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 leading-6 outline-none placeholder:text-ink-muted"
      />
      {busy ? (
        <button
          type="button"
          onClick={onStop}
          className="flex size-10 shrink-0 items-center justify-center rounded-control bg-ink text-paper transition-[background-color,transform] duration-100 hover:bg-ink-soft active:scale-[0.97]"
          aria-label="Stop the answer"
        >
          <Square className="size-3.5 fill-current" aria-hidden />
        </button>
      ) : (
        <button
          type="submit"
          disabled={!question}
          className="flex size-10 shrink-0 items-center justify-center rounded-control bg-ink text-paper transition-[background-color,transform] duration-100 hover:bg-ink-soft active:scale-[0.97] disabled:bg-line-strong disabled:text-surface"
          aria-label="Send question"
        >
          <ArrowUp className="size-4.5" strokeWidth={2.25} aria-hidden />
        </button>
      )}
    </form>
  );
}
