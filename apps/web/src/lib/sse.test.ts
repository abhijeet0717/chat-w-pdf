import { describe, expect, it } from 'vitest';

import { parseEventBlock, readEvents } from './sse.ts';

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events = [];
  for await (const event of readEvents(stream)) {
    events.push(event);
  }
  return events;
}

describe('readEvents', () => {
  it('reassembles events split across network chunks', async () => {
    const events = await collect(
      streamOf(
        'event: sources\ndata: {"sources":[]}\n\nevent: del',
        'ta\ndata: {"text":"Hi"}\n',
        '\nevent: done\ndata: {}\n\n',
      ),
    );

    expect(events).toEqual([
      { event: 'sources', data: '{"sources":[]}' },
      { event: 'delta', data: '{"text":"Hi"}' },
      { event: 'done', data: '{}' },
    ]);
  });

  it('handles multi-byte characters split between chunks', async () => {
    const bytes = new TextEncoder().encode('data: {"text":"café"}\n\n');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 18));
        controller.enqueue(bytes.slice(18));
        controller.close();
      },
    });

    expect(await collect(stream)).toEqual([
      { event: 'message', data: '{"text":"café"}' },
    ]);
  });

  it('accepts CRLF line endings and a final event without a blank line', async () => {
    expect(
      await collect(
        streamOf('event: done\r\ndata: {}\r\n\r\nevent: x\ndata: 1'),
      ),
    ).toEqual([
      { event: 'done', data: '{}' },
      { event: 'x', data: '1' },
    ]);
  });
});

describe('parseEventBlock', () => {
  it('joins multi-line data and skips comments', () => {
    expect(parseEventBlock(': keep-alive\ndata: a\ndata: b')).toEqual({
      event: 'message',
      data: 'a\nb',
    });
  });

  it('ignores blocks without data', () => {
    expect(parseEventBlock(': keep-alive')).toBeUndefined();
  });
});
