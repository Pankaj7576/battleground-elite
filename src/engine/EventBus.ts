/**
 * Minimal typed publish/subscribe bus.
 *
 * Used instead of ad-hoc callbacks so modules (HUD, engine, input) can react to
 * lifecycle events without importing each other directly — which keeps the
 * dependency graph one-directional: `main → engine → subsystems`.
 *
 * This module is deliberately dependency-free: it takes its error sink as a
 * constructor argument rather than importing the diagnostics module. That keeps
 * it importable by plain Node unit tests (which cannot resolve the extensionless
 * ESM specifiers Vite uses) and preserves the direction `engine → diagnostics`.
 */

export type EngineEvents = {
  /** Rendering surface was (re)created or resized. */
  resize: { width: number; height: number };
  /** A fixed simulation step completed. */
  tick: { elapsed: number; delta: number };
  /** Rendering quality tier changed. */
  quality: { tier: string };
  /** A fatal error should be surfaced to the player. */
  error: { message: string; cause?: unknown };
};

type Handler<T> = (payload: T) => void;

/** Receives the event name and the error a listener threw. */
export type ListenerErrorSink = (event: string, error: unknown) => void;

export class EventBus {
  private readonly handlers = new Map<keyof EngineEvents, Set<Handler<never>>>();
  private readonly onListenerError: ListenerErrorSink | undefined;

  constructor(onListenerError?: ListenerErrorSink) {
    this.onListenerError = onListenerError;
  }

  /** Subscribe. Returns an unsubscribe function. */
  on<K extends keyof EngineEvents>(event: K, handler: Handler<EngineEvents[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as Handler<never>);
    return () => this.off(event, handler);
  }

  /** Unsubscribe a single handler. */
  off<K extends keyof EngineEvents>(event: K, handler: Handler<EngineEvents[K]>): void {
    this.handlers.get(event)?.delete(handler as Handler<never>);
  }

  /** Fire an event to every subscriber. */
  emit<K extends keyof EngineEvents>(event: K, payload: EngineEvents[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    // Copy first: a handler may unsubscribe itself during dispatch.
    for (const handler of [...set]) {
      try {
        (handler as Handler<EngineEvents[K]>)(payload);
      } catch (err) {
        this.onListenerError?.(String(event), err);
        // One broken listener must never take the whole game down.
        console.error(`[EventBus] listener for "${String(event)}" threw`, err);
      }
    }
  }

  /** Drop every subscription (used on teardown). */
  clear(): void {
    this.handlers.clear();
  }
}
