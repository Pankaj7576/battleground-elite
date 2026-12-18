/**
 * Unit tests for the engine event bus.
 *
 * The bus is the only coupling between subsystems, so its failure modes matter:
 * a listener that throws, or unsubscribes itself mid-dispatch, must never break
 * the rest of the frame.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../src/engine/EventBus.ts';

test('delivers a payload to every subscriber', () => {
  const bus = new EventBus();
  const seen: number[] = [];

  bus.on('tick', (p) => seen.push(p.delta));
  bus.on('tick', (p) => seen.push(p.delta * 2));

  bus.emit('tick', { elapsed: 1, delta: 0.5 });

  assert.deepEqual(seen, [0.5, 1]);
});

test('returns an unsubscribe function', () => {
  const bus = new EventBus();
  let calls = 0;

  const off = bus.on('quality', () => {
    calls += 1;
  });

  bus.emit('quality', { tier: 'low' });
  off();
  bus.emit('quality', { tier: 'high' });

  assert.equal(calls, 1, 'handler must stop firing after unsubscribe');
});

test('off() removes a specific handler only', () => {
  const bus = new EventBus();
  let a = 0;
  let b = 0;
  const handlerA = (): void => {
    a += 1;
  };
  const handlerB = (): void => {
    b += 1;
  };

  bus.on('quality', handlerA);
  bus.on('quality', handlerB);
  bus.off('quality', handlerA);
  bus.emit('quality', { tier: 'medium' });

  assert.equal(a, 0);
  assert.equal(b, 1);
});

test('a throwing listener does not take down the others', () => {
  const bus = new EventBus(() => {
    /* swallow: this test only cares that dispatch continues */
  });
  let reached = false;

  bus.on('error', () => {
    throw new Error('listener exploded');
  });
  bus.on('error', () => {
    reached = true;
  });

  // Must not throw out of emit().
  bus.emit('error', { message: 'boom' });

  assert.ok(reached, 'second listener must still run');
});

test('a handler unsubscribing itself during dispatch is safe', () => {
  const bus = new EventBus();
  let first = 0;
  let second = 0;

  const offFirst = bus.on('tick', () => {
    first += 1;
    offFirst(); // mutate the set while it is being iterated
  });
  bus.on('tick', () => {
    second += 1;
  });

  bus.emit('tick', { elapsed: 0, delta: 0.016 });
  bus.emit('tick', { elapsed: 0, delta: 0.016 });

  assert.equal(first, 1, 'self-unsubscribed handler fires exactly once');
  assert.equal(second, 2, 'other handler keeps firing');
});

test('events are isolated from each other', () => {
  const bus = new EventBus();
  let ticks = 0;
  let resizes = 0;

  bus.on('tick', () => {
    ticks += 1;
  });
  bus.on('resize', () => {
    resizes += 1;
  });

  bus.emit('tick', { elapsed: 0, delta: 0.016 });
  assert.equal(ticks, 1);
  assert.equal(resizes, 0, 'a resize listener must not see tick events');
});

test('clear() drops every subscription', () => {
  const bus = new EventBus();
  let calls = 0;
  bus.on('tick', () => {
    calls += 1;
  });

  bus.clear();
  bus.emit('tick', { elapsed: 0, delta: 0.016 });

  assert.equal(calls, 0);
});

test('emitting an event with no listeners is a no-op', () => {
  const bus = new EventBus();
  assert.doesNotThrow(() => bus.emit('quality', { tier: 'high' }));
});

test('listener errors are routed to the injected error sink', () => {
  const captured: Array<{ event: string; error: unknown }> = [];
  const bus = new EventBus((event, error) => captured.push({ event, error }));

  bus.on('quality', () => {
    throw new Error('boom');
  });

  // console.error is expected here; suppress it so the test output stays clean.
  const originalError = console.error;
  console.error = () => {};
  try {
    bus.emit('quality', { tier: 'low' });
  } finally {
    console.error = originalError;
  }

  assert.equal(captured.length, 1, 'the sink must be invoked exactly once');
  assert.equal(captured[0].event, 'quality');
  assert.match(String((captured[0].error as Error).message), /boom/);
});
