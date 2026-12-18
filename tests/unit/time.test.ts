/**
 * Unit tests for the fixed-timestep clock.
 *
 * The clock is the one piece of the engine that is fully deterministic and
 * DOM-free, so it carries the bulk of the unit-test budget: simulation
 * correctness on mobile depends entirely on these rules holding.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Time } from '../../src/engine/Time.ts';

/** Controllable clock so tests do not depend on real time. */
function fakeClock(start = 0): { now(): number; advance(ms: number): void } {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

const STEP_MS = 1000 / 60;

test('first advance seeds the clock and simulates nothing', () => {
  const clock = fakeClock();
  const time = new Time(1 / 60, 5, clock);

  assert.equal(time.advance(), 0, 'must not simulate on the very first frame');
  assert.equal(time.delta, 0);
  assert.equal(time.elapsed, 0);
});

test('a clock that starts at exactly zero still seeds correctly', () => {
  // Regression guard: `last === 0` used to re-seed every frame, so a clock
  // reporting an initial 0 would never advance time at all.
  const clock = fakeClock(0);
  const time = new Time(1 / 60, 5, clock);

  assert.equal(time.advance(), 0, 'first call seeds');
  clock.advance(STEP_MS);
  assert.equal(time.advance(), 1, 'second call must simulate one step');
  assert.ok(time.elapsed > 0, 'elapsed time must accumulate');
});

test('accumulates real time into fixed steps', () => {
  const clock = fakeClock();
  // maxSteps=10 so this test exercises pure accumulation, not the step cap
  // (which has its own test below).
  const time = new Time(1 / 60, 10, clock);
  time.advance();

  clock.advance(100); // 0.1s → 6 steps at 60 Hz
  const steps = time.advance();

  assert.equal(steps, 6);
  assert.ok(Math.abs(time.elapsed - 0.1) < 1e-9, `elapsed=${time.elapsed}`);
});

test('a huge frame delta is clamped instead of simulating minutes', () => {
  const clock = fakeClock();
  const time = new Time(1 / 60, 5, clock);
  time.advance();

  // Simulates an Android WebView resuming after being backgrounded.
  clock.advance(5000);
  const steps = time.advance();

  assert.equal(time.delta, 0.25, 'delta must clamp to 0.25s');
  assert.equal(steps, 5, 'must stop at maxStepsPerFrame');
  // The 5 simulated steps advance elapsed normally; it is the *un-simulated*
  // remainder that must be discarded rather than queued up for later frames.
  assert.ok(Math.abs(time.elapsed - 5 * (1 / 60)) < 1e-9, `elapsed=${time.elapsed}`);
  assert.equal(time.alpha, 0, 'un-simulated remainder must be discarded');
});

test('never exceeds maxStepsPerFrame even on a sustained stall', () => {
  const clock = fakeClock();
  const time = new Time(1 / 60, 3, clock);
  time.advance();

  for (let i = 0; i < 4; i += 1) {
    clock.advance(500);
    assert.ok(time.advance() <= 3, 'step cap must hold on every frame');
  }
});

test('alpha stays inside [0, 1) between fixed steps', () => {
  const clock = fakeClock();
  const time = new Time(1 / 60, 5, clock);
  time.advance();

  for (const ms of [4, 8, 12, 16, 20, 40]) {
    clock.advance(ms);
    time.advance();
    assert.ok(time.alpha >= 0 && time.alpha < 1, `alpha=${time.alpha} after ${ms}ms`);
  }
});

test('clock running backwards yields a zero delta, never a negative one', () => {
  const clock = fakeClock(1000);
  const time = new Time(1 / 60, 5, clock);
  time.advance();

  clock.advance(-500);
  const steps = time.advance();

  assert.equal(time.delta, 0);
  assert.equal(steps, 0);
});

test('fps is reported only after half a second of samples', () => {
  const clock = fakeClock();
  const time = new Time(1 / 60, 5, clock);
  time.advance();

  assert.equal(time.fps, 0, 'no sample window has elapsed yet');

  // Drive realistic one-frame-at-a-time deltas: a single huge jump is clamped
  // to 0.25s and would never open a sample window on its own.
  for (let i = 0; i < 40; i += 1) {
    clock.advance(STEP_MS);
    time.advance();
  }

  assert.ok(time.fps > 50 && time.fps < 70, `fps=${time.fps} should sit near 60`);
});
