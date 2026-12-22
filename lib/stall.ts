/**
 * Guards for files passed on from another site. A server that takes the
 * connection and then says nothing would hold the request until the platform
 * kills it, minutes later, before anything can be given back. These end it
 * once it has gone quiet, and leave a slow file that is still coming alone.
 */

/** Runs a fetch, ending it if its answer doesn't start within `ms`. The body has no limit here. */
export async function answerWithin(ms: number, visitor: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<Response>): Promise<Response> {
  const quiet = new AbortController();
  const timer = setTimeout(() => quiet.abort(new StalledError(`no answer in ${ms / 1000}s`)), ms);
  try {
    return await run(visitor ? AbortSignal.any([visitor, quiet.signal]) : quiet.signal);
  } catch (err) {
    throw quiet.signal.aborted && !visitor?.aborted ? quiet.signal.reason : err;
  } finally {
    clearTimeout(timer);
  }
}

/** The other site went quiet. */
export class StalledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StalledError";
  }
}

/**
 * Passes `body` through. When it breaks off, or sends nothing for `idleMs`
 * while the visitor is waiting for more, `onBreak` runs and the stream ends
 * in an error. Not when the visitor is the one who left.
 */
export function passThrough(
  body: ReadableStream<Uint8Array>,
  { idleMs, visitor, onBreak }: { idleMs: number; visitor: AbortSignal; onBreak: () => Promise<unknown> }
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Timed only while a read is waiting, so a visitor on a slow line is never cut off.
        const quiet = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new StalledError(`nothing for ${idleMs / 1000}s`)), idleMs);
        });
        const { done, value } = await Promise.race([reader.read(), quiet]);
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        void reader.cancel(err).catch(() => {});
        if (!visitor.aborted) await onBreak();
        controller.error(err);
      } finally {
        clearTimeout(timer);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
