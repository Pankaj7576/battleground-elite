/**
 * Runtime error collection.
 *
 * The headless smoke test cannot read the browser console, so anything that
 * goes wrong during boot has to be carried *out* of the page. Errors recorded
 * here are folded into the self-test report, which is how `tools/smoke.mjs`
 * fails the build on a broken render path instead of passing on a blank
 * screenshot.
 *
 * Bounded at `MAX_ENTRIES` so a runaway error loop cannot leak memory.
 */

const MAX_ENTRIES = 20;

const entries: string[] = [];

/** Record a runtime failure. Silent after the cap is reached. */
export function recordError(context: string, error: unknown): void {
  if (entries.length >= MAX_ENTRIES) return;

  let detail: string;
  if (error instanceof Error) {
    detail = error.message;
    // Stacks are useful but noisy; keep the first line only.
    const firstLine = error.stack?.split('\n')[0];
    if (firstLine && !detail.includes(firstLine)) detail = `${detail} (${firstLine.trim()})`;
  } else if (typeof error === 'string') {
    detail = error;
  } else {
    try {
      detail = JSON.stringify(error) ?? String(error);
    } catch {
      detail = String(error);
    }
  }

  entries.push(`${context}: ${detail}`);
}

/** Every error recorded so far, in order. */
export function getErrors(): readonly string[] {
  return entries;
}

/** True if anything has failed since boot. */
export function hasErrors(): boolean {
  return entries.length > 0;
}

/** Clear the log (used between test phases). */
export function clearErrors(): void {
  entries.length = 0;
}
