/**
 * BATTLEGROUND ELITE — entry point.
 *
 * Boot order:
 *   1. parse query flags
 *   2. construct the engine (creates the WebGL context)
 *   3. load the world while driving the loading bar
 *   4. show the title screen — or, under `?selftest=1`, start immediately
 *
 * Every failure path ends at the on-screen error surface, never at a silent
 * black screen.
 */

import { APP_VERSION, QUALITY, type QualityTier } from './config/constants';
import { Engine } from './engine/Engine';
import { recordError } from './engine/diagnostics';

interface BootFlags {
  selfTest: boolean;
  stats: boolean;
  quality: QualityTier;
}

/** Read `?selftest=1&stats=1&quality=low` style flags. */
function readFlags(): BootFlags {
  const params = new URLSearchParams(window.location.search);
  const quality = params.get('quality');
  const tier: QualityTier =
    quality === 'low' || quality === 'high' || quality === 'medium' ? quality : 'medium';

  return {
    selfTest: params.get('selftest') === '1',
    stats: params.get('stats') === '1',
    quality: tier,
  };
}

function requireCanvas(): HTMLCanvasElement {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Render surface #game-canvas is missing from index.html');
  }
  return canvas;
}

/** Long-press must never open the Android/WebView context menu over the HUD. */
function suppressContextMenu(target: HTMLElement): void {
  target.addEventListener('contextmenu', (event) => event.preventDefault());
}

async function boot(): Promise<void> {
  const flags = readFlags();
  const canvas = requireCanvas();
  suppressContextMenu(document.body);

  const versionEl = document.getElementById('build-version');
  if (versionEl) versionEl.textContent = `v${APP_VERSION}`;

  const engine = new Engine({
    canvas,
    selfTest: flags.selfTest,
    stats: flags.stats,
    tier: flags.quality,
  });

  // Exposed for debugging from `chrome://inspect` or the smoke test.
  (window as unknown as { __BE?: Engine }).__BE = engine;

  try {
    engine.screens.show('loading');
    await engine.load((progress, status) => engine.screens.setLoading(progress, status));

    if (flags.selfTest) {
      // Headless runs cannot click, so skip the title screen entirely.
      engine.screens.show('hud');
      engine.start();
      return;
    }

    engine.screens.show('title');
    const playButton = document.getElementById('play-button');
    playButton?.addEventListener(
      'click',
      () => {
        engine.screens.show('hud');
        engine.start();
      },
      { once: true },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[BATTLEGROUND ELITE] boot failed', err);
    engine.fail(`Could not start the renderer: ${message}`);
  }
}

/** Report unhandled errors during play rather than dying silently. */
window.addEventListener('error', (event) => {
  recordError('window.onerror', event.error ?? event.message);
});

window.addEventListener('unhandledrejection', (event) => {
  recordError('unhandledrejection', event.reason);
});

void boot();

// Keep the tree-shaker honest about the quality table being referenced.
void QUALITY;
