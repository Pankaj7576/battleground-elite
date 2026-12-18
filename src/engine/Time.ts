/**
 * Frame clock with a fixed-timestep accumulator.
 *
 * Rendering wants `delta`; simulation wants a *stable* step so physics and AI
 * behave identically at 30, 60 or 120 fps. This class bridges the two:
 *
 *   real elapsed time → clamped delta → accumulated → N fixed `step()` calls
 *
 * The clamp matters on mobile: when the WebView is backgrounded and resumed,
 * `performance.now()` jumps by minutes. Without a clamp the first frame back
 * would try to simulate minutes of physics and the player would fall through
 * the world.
 */

/** Longest real delta we are willing to treat as "one frame". */
const MAX_DELTA = 0.25;

export class Time {
  /** Fixed simulation step in seconds (60 Hz). */
  readonly fixedStep: number;

  /** Maximum fixed steps consumed per frame — prevents a death spiral. */
  readonly maxStepsPerFrame: number;

  private readonly clock: { now(): number };
  private last = 0;
  /** Distinguishes "not yet seeded" from a legitimate timestamp of exactly 0. */
  private seeded = false;
  private accumulator = 0;

  /** Seconds since the clock started, excluding paused time. */
  elapsed = 0;
  /** Duration of the most recent real frame, in seconds (clamped). */
  delta = 0;
  /** Smoothed frames-per-second, for the stats overlay. */
  fps = 0;
  /** Fixed steps executed during the most recent `advance()`. */
  steps = 0;
  private fpsAccumulator = 0;
  private fpsFrames = 0;

  constructor(fixedStep = 1 / 60, maxStepsPerFrame = 5, clock: { now(): number } = performance) {
    this.fixedStep = fixedStep;
    this.maxStepsPerFrame = maxStepsPerFrame;
    this.clock = clock;
  }

  /**
   * Advance the clock and report how many fixed steps are due.
   * Call exactly once per rendered frame, before running the simulation.
   */
  advance(): number {
    const now = this.clock.now();

    // First frame: seed the clock so we do not simulate a huge opening step.
    // Uses an explicit flag rather than `last === 0`, because a clock that
    // legitimately reports 0 would otherwise re-seed on every frame.
    if (!this.seeded) {
      this.seeded = true;
      this.last = now;
      this.delta = 0;
      this.steps = 0;
      return 0;
    }

    const raw = (now - this.last) / 1000;
    this.last = now;
    this.delta = raw > MAX_DELTA ? MAX_DELTA : raw < 0 ? 0 : raw;

    this.accumulator += this.delta;

    let steps = 0;
    while (this.accumulator >= this.fixedStep && steps < this.maxStepsPerFrame) {
      this.accumulator -= this.fixedStep;
      this.elapsed += this.fixedStep;
      steps += 1;
    }

    // If we hit the step cap we are hopelessly behind; drop the remainder so
    // the next frame starts fresh instead of queued up forever.
    if (steps === this.maxStepsPerFrame) this.accumulator = 0;

    this.steps = steps;
    this.updateFps();
    return steps;
  }

  /** Seconds of interpolation left over between fixed steps (0..1). */
  get alpha(): number {
    return this.accumulator / this.fixedStep;
  }

  private updateFps(): void {
    this.fpsAccumulator += this.delta;
    this.fpsFrames += 1;
    // Refresh roughly twice a second so the number is readable.
    if (this.fpsAccumulator >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAccumulator;
      this.fpsAccumulator = 0;
      this.fpsFrames = 0;
    }
  }
}
