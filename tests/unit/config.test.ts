/**
 * Configuration invariants.
 *
 * These are cheap assertions about numbers that would be expensive to debug on
 * a phone: a quality tier with a render scale above 1.0, or two collision
 * layers sharing a bit, would only surface as visual glitches or phantom
 * collisions days later.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATMOSPHERE,
  COLLISION_LAYERS,
  LOOK,
  PLAYER,
  QUALITY,
} from '../../src/config/constants.ts';

test('quality tiers step up in render scale and pixel ratio', () => {
  const order = ['low', 'medium', 'high'] as const;

  for (let i = 1; i < order.length; i += 1) {
    const previous = QUALITY[order[i - 1]];
    const current = QUALITY[order[i]];

    assert.ok(
      current.renderScale > previous.renderScale,
      `${order[i]} renderScale must exceed ${order[i - 1]}`,
    );
    assert.ok(
      current.maxPixelRatio >= previous.maxPixelRatio,
      `${order[i]} maxPixelRatio must be >= ${order[i - 1]}`,
    );
    assert.ok(
      current.shadowMapSize >= previous.shadowMapSize,
      `${order[i]} shadowMapSize must be >= ${order[i - 1]}`,
    );
  }
});

test('every render scale stays at or below 1.0 (never supersamples)', () => {
  for (const [tier, quality] of Object.entries(QUALITY)) {
    assert.ok(quality.renderScale > 0, `${tier} renderScale must be positive`);
    assert.ok(quality.renderScale <= 1, `${tier} renderScale must not exceed 1.0`);
    assert.ok(quality.maxPixelRatio >= 1, `${tier} maxPixelRatio must be >= 1`);
  }
});

test('only the low tier disables shadows', () => {
  assert.equal(QUALITY.low.shadows, false);
  assert.equal(QUALITY.medium.shadows, true);
  assert.equal(QUALITY.high.shadows, true);
});

test('ADS zooms in relative to hip-fire', () => {
  assert.ok(
    PLAYER.FOV_ADS < PLAYER.FOV,
    'aim-down-sights FOV must be narrower than hip-fire FOV',
  );
  assert.ok(PLAYER.FOV > 40 && PLAYER.FOV < 110, 'hip-fire FOV must stay in a sane range');
});

test('eye height is a plausible human height', () => {
  assert.ok(
    PLAYER.EYE_HEIGHT > 1.0 && PLAYER.EYE_HEIGHT < 2.0,
    `eye height ${PLAYER.EYE_HEIGHT}m is outside the human range`,
  );
});

test('pitch is clamped below a vertical flip', () => {
  assert.ok(LOOK.MAX_PITCH > 0 && LOOK.MAX_PITCH < Math.PI / 2);
  assert.ok(LOOK.SENSITIVITY > 0, 'sensitivity must be positive');
});

test('collision layers are distinct, non-overlapping bits', () => {
  const values = Object.values(COLLISION_LAYERS);
  assert.equal(new Set(values).size, values.length, 'layer bits must be unique');

  for (const value of values) {
    assert.ok(value > 0, 'layer must be a positive bit');
    assert.equal(value & (value - 1), 0, `layer ${value} must be a single bit`);
  }
});

test('fog range is ordered and matches the sky horizon', () => {
  assert.ok(ATMOSPHERE.fogNear < ATMOSPHERE.fogFar, 'fogNear must be < fogFar');
  assert.ok(ATMOSPHERE.fogFar > 50, 'fogFar should reach past the map props');
  // Both are CSS colours; a malformed one would silently render black.
  assert.match(ATMOSPHERE.horizon, /^#[0-9a-f]{6}$/i);
  assert.match(ATMOSPHERE.zenith, /^#[0-9a-f]{6}$/i);
  assert.match(ATMOSPHERE.ground, /^#[0-9a-f]{6}$/i);
});
