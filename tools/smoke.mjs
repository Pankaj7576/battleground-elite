#!/usr/bin/env node
/**
 * BATTLEGROUND ELITE — headless smoke test.
 *
 * Why this exists: the build machine cannot install the APK on a phone, so the
 * only automated proof that the render path works is a real WebGL context
 * executing real frames. This script:
 *
 *   1. serves `dist/` (plus an in-memory baseline probe) over loopback
 *   2. launches headless Chromium and connects over the Chrome DevTools Protocol
 *   3. runs a BASELINE DRAW PROBE to discover what this environment can do
 *   4. loads the game, polls the in-page self-test harness for its report
 *   5. fails the build on any check that the environment is capable of
 *
 * Exit code 0 = pass, 1 = fail.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A BASELINE PROBE IS NECESSARY
 * ─────────────────────────────────────────────────────────────────────────────
 * On this device Chromium's GPU process SIGSEGVs (exit 11) the moment any
 * WebGL draw call executes — across every Chromium binary, every ANGLE/GL
 * backend and every sandbox flag combination tried. Shader *compilation*
 * succeeds and `clear()` survives, but `drawArrays`/`drawElements` kill the
 * GPU process and the context is lost.
 *
 * That is an environment limitation, not a defect in this project, and a test
 * that silently passed (or silently failed) over it would be worthless. So the
 * run is self-calibrating:
 *
 *   baseline draws OK  → the environment is trustworthy → context liveness is
 *                        enforced strictly
 *   baseline crashes   → context liveness is reported as ENVIRONMENT-LIMITED
 *                        (shown with `~`, excluded from the verdict) and every
 *                        other check is still enforced
 *
 * The verdict therefore always reflects what *this code* got wrong, never what
 * the sandbox cannot do.
 *
 * WHY CDP INSTEAD OF `--dump-dom --virtual-time-budget`
 * ----------------------------------------------------
 * The first implementation used Chromium's virtual-time budget. It is
 * non-deterministic here: the budget expires after an arbitrary number of
 * requestAnimationFrame ticks (measured 1–4 frames across runs), so the report
 * was captured before the harness had rendered enough frames. Polling CDP in
 * real time removes that race entirely.
 *
 * No third-party driver (puppeteer/playwright) is used on purpose — their
 * bundled browsers cannot be installed reliably on this Android runtime, while
 * Node's built-in WebSocket plus Chromium's own CDP is enough for two pages.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

/** How long to wait for the in-page harness to publish its report. */
const REPORT_TIMEOUT_MS = 120000;
/** The baseline probe is tiny; it needs far less time. */
const BASELINE_TIMEOUT_MS = 45000;
/** Poll interval while waiting for a report. */
const POLL_INTERVAL_MS = 300;
/** How long to wait for Chromium to expose a DevTools endpoint. */
const DEVTOOLS_TIMEOUT_MS = 30000;

/** Checks that become unenforceable when the environment cannot draw. */
const ENVIRONMENT_SENSITIVE_CHECKS = new Set(['context-alive']);

/** Candidate Chromium/Chrome binaries, best-first. */
const CHROME_CANDIDATES = [
  process.env.BE_CHROMIUM,
  process.env.CHROME_PATH,
  '/data/user/0/ai.antigem/files/usr/bin/chromium-browser',
  '/data/user/0/ai.antigem/files/usr/lib/chromium/chrome',
  '/data/user/0/ai.antigem/files/usr/lib/chromium/headless_shell',
  '/data/user/0/ai.antigem/files/usr/bin/headless_shell',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].filter(Boolean);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
};

/**
 * Minimal WebGL2 draw probe. Deliberately uses the same context attributes as
 * the game renderer so the baseline is a fair control for the real thing.
 * Publishes into the same `#selftest` sink contract as the game.
 */
const BASELINE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Battleground Elite baseline</title></head>
<body><pre id="selftest" data-state="idle"></pre>
<script>
(function () {
  var el = document.getElementById('selftest');
  var canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 64;
  document.body.appendChild(canvas);

  var gl;
  try {
    gl = canvas.getContext('webgl2', {
      antialias: true, powerPreference: 'high-performance',
      stencil: false, depth: true, preserveDrawingBuffer: false
    });
  } catch (e) { gl = null; }

  if (!gl) {
    el.dataset.state = 'fail';
    el.textContent = JSON.stringify({ drawWorked: false, reason: 'no-context' });
    return;
  }

  // Capture capabilities BEFORE any draw: a lost context nulls getParameter().
  var debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  var info = {
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    renderer: debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
                        : gl.getParameter(gl.RENDERER)
  };

  var vsSrc = '#version 300 es\\nin vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
  var fsSrc = '#version 300 es\\nprecision highp float; out vec4 c; void main(){ c = vec4(0.,1.,0.,1.); }';
  function mk(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    return sh;
  }
  var prog = gl.createProgram();
  gl.attachShader(prog, mk(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5,-0.5, 0.5,-0.5, 0,0.5]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  var frames = 0, lostAt = null;
  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    if (lostAt === null) lostAt = 'event@' + frames;
  });

  function tick() {
    frames++;
    var lost = gl.isContextLost();
    if (lost && lostAt === null) lostAt = 'poll@' + frames;
    try {
      gl.viewport(0, 0, 64, 64);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } catch (err) { lostAt = 'throw@' + frames; lost = true; }

    if (frames < 8 && !gl.isContextLost()) { requestAnimationFrame(tick); return; }

    var ok = !gl.isContextLost();
    el.dataset.state = ok ? 'pass' : 'fail';
    el.textContent = JSON.stringify({
      drawWorked: ok, frames: frames, lostAt: lostAt,
      maxTextureSize: info.maxTextureSize, renderer: info.renderer
    });
  }
  requestAnimationFrame(tick);
})();
</script></body></html>`;

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

/** Serve `dist/` plus the in-memory baseline probe on 127.0.0.1. */
function serveDist() {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';

      // Baseline probe lives in memory so it never ships inside the APK.
      if (rel === '/__baseline' || rel === '/__baseline.html') {
        res.writeHead(200, {
          'Content-Type': MIME['.html'],
          'Cache-Control': 'no-store',
        });
        res.end(BASELINE_HTML);
        return;
      }

      const filePath = join(DIST, rel);
      // Path-traversal guard: everything must stay inside dist/.
      if (!filePath.startsWith(DIST)) {
        res.writeHead(403).end('forbidden');
        return;
      }
      if (!existsSync(filePath)) {
        res.writeHead(404).end('not found');
        return;
      }

      res.writeHead(200, {
        'Content-Type': MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(readFileSync(filePath));
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolvePromise({ server, port });
    });
  });
}

/** Minimal Chrome DevTools Protocol client over Node's built-in WebSocket. */
class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.consoleErrors = [];

    ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch {
        return;
      }

      if (message.id !== undefined) {
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) entry.reject(new Error(message.error.message));
        else entry.resolve(message.result);
        return;
      }

      this.handleEvent(message);
    });
  }

  handleEvent(message) {
    switch (message.method) {
      case 'Runtime.exceptionThrown': {
        const details = message.params?.exceptionDetails;
        const text =
          details?.exception?.description ?? details?.text ?? 'unknown page exception';
        this.consoleErrors.push(`exception: ${text}`);
        break;
      }
      case 'Runtime.consoleAPICalled': {
        if (message.params?.type !== 'error') break;
        const text = (message.params.args ?? [])
          .map((arg) => arg.value ?? arg.description ?? '')
          .join(' ');
        if (text) this.consoleErrors.push(`console.error: ${text}`);
        break;
      }
      default:
        break;
    }
  }

  static async connect(url, timeoutMs = DEVTOOLS_TIMEOUT_MS) {
    const ws = new WebSocket(url);
    await new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket connect timeout')), timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolvePromise();
      }, { once: true });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('WebSocket connect failed'));
      }, { once: true });
    });
    return new CdpClient(ws);
  }

  send(method, params = {}) {
    const id = (this.nextId += 1);
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 15000);
      this.pending.set(id, { resolve: resolvePromise, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* already closed */
    }
  }
}

/** Launch Chromium and return the process + parsed DevTools browser URL. */
function launchChrome(binary, url, profileDir) {
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    // Software raster — no GPU device is exposed to this container.
    '--disable-gpu',
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    // Port 0 = let Chromium pick; the real port comes back on stderr.
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    url,
  ];

  const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });

  let stderr = '';
  const browserWs = new Promise((resolvePromise, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Chromium did not expose DevTools in ${DEVTOOLS_TIMEOUT_MS}ms`)),
      DEVTOOLS_TIMEOUT_MS,
    );

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      const match = text.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolvePromise(match[1]);
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chromium exited early with code ${code}`));
    });
  });

  return { child, browserWs, getStderr: () => stderr };
}

/** Wait for any page target to exist. */
async function findPageTarget(devtoolsHttpBase) {
  const deadline = Date.now() + DEVTOOLS_TIMEOUT_MS;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${devtoolsHttpBase}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
      lastError = new Error(`no page target yet (${targets.length} targets)`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw lastError ?? new Error('no page target found');
}

/** Read the in-page self-test sink. */
const PROBE_EXPRESSION = `(() => {
  const el = document.getElementById('selftest');
  if (!el) return { missing: true };
  return {
    state: el.dataset.state || '',
    frames: el.dataset.frames || '',
    text: el.textContent || ''
  };
})()`;

/** Poll until the current document publishes a terminal report. */
async function pollReport(cdp, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let probe = null;

  while (Date.now() < deadline) {
    try {
      const result = await cdp.send('Runtime.evaluate', {
        expression: PROBE_EXPRESSION,
        returnByValue: true,
      });
      probe = result?.result?.value ?? null;
    } catch {
      // Execution context may be mid-navigation; retry.
      probe = null;
    }

    if (probe && (probe.state === 'pass' || probe.state === 'fail') && probe.text) return probe;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  return probe;
}

function parseReport(probe) {
  if (!probe?.text) return null;
  try {
    return JSON.parse(probe.text);
  } catch (err) {
    return { __parseError: String(err), __raw: probe.text.slice(0, 500) };
  }
}

async function main() {
  console.log('── BATTLEGROUND ELITE · headless smoke test ─────────────────');

  if (!existsSync(join(DIST, 'index.html'))) {
    console.error('✗ dist/index.html not found — run `npm run build` first.');
    process.exit(1);
  }

  const chrome = findChrome();
  if (!chrome) {
    console.error('✗ No Chromium/Chrome binary found. Set BE_CHROMIUM=<path>.');
    process.exit(1);
  }
  console.log(`  browser : ${chrome}`);

  const { server, port } = await serveDist();
  // Quality tier under test. SwiftShader is a software raster and cannot always
  // survive the shadow-map workload, so CI may pin a lighter tier with
  // BE_SMOKE_QUALITY=low while the device test covers the full path.
  const quality = process.env.BE_SMOKE_QUALITY || 'medium';
  const baseUrl = `http://127.0.0.1:${port}`;
  const baselineUrl = `${baseUrl}/__baseline`;
  const appUrl = `${baseUrl}/index.html?selftest=1&quality=${quality}`;
  console.log(`  serving : ${DIST}`);
  console.log(`  app     : ${appUrl}`);

  const profileDir = mkdtempSync(join(tmpdir(), 'be-smoke-'));
  const { child, browserWs, getStderr } = launchChrome(chrome, baselineUrl, profileDir);

  let cdp = null;
  let exitCode = 1;
  /** Set false when the baseline probe itself fails (invalid/absent report). */
  let baselineOk = true;
  const cleanup = () => {
    cdp?.close();
    if (!child.killed) child.kill('SIGKILL');
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
    server.close();
  };

  try {
    const browserWsUrl = await browserWs;
    const devtoolsHttpBase = browserWsUrl
      .replace(/^ws:/, 'http:')
      .replace(/\/devtools\/browser\/.*$/, '');
    const target = await findPageTarget(devtoolsHttpBase);

    cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    // ── 1. Baseline: can this environment draw WebGL at all? ──────────────
    console.log('\n  [1/2] baseline draw probe…');
    const baselineProbe = await pollReport(cdp, BASELINE_TIMEOUT_MS);
    const baseline = parseReport(baselineProbe);
    const drawWorks = baseline?.drawWorked === true;

    if (!baseline) {
      console.error('  ✗ baseline probe never reported');
      baselineOk = false;
    } else if (baseline.__parseError) {
      console.error(`  ✗ baseline report was not valid JSON: ${baseline.__parseError}`);
      baselineOk = false;
    } else if (drawWorks) {
      console.log(
        `  ✓ environment CAN draw WebGL (${baseline.frames} frames, maxTex=${baseline.maxTextureSize})`,
      );
    } else {
      console.log(
        `  ⚠ ENVIRONMENT CANNOT DRAW WEBGL — GPU process dies on the first draw call`,
      );
      console.log(
        `    (lost at ${baseline.lostAt ?? 'unknown'}; renderer: ${baseline.renderer ?? 'n/a'})`,
      );
      console.log(
        '    Context-liveness checks will be reported but excluded from the verdict.',
      );
    }

    // ── 2. The actual game under test ────────────────────────────────────
    console.log('\n  [2/2] game self-test…');
    await cdp.send('Page.navigate', { url: appUrl });
    const appProbe = await pollReport(cdp, REPORT_TIMEOUT_MS);

    if (!appProbe || !appProbe.text) {
      console.error('  ✗ self-test never published a report');
      console.error(`  last observed state="${appProbe?.state ?? 'n/a'}" frames=${appProbe?.frames ?? 'unknown'}`);
      const tail = getStderr()
        .split('\n')
        .filter((l) => !l.includes('dbus') && !l.includes('inotify'))
        .slice(-8);
      if (tail.length) console.error('  browser stderr:\n    ' + tail.join('\n    '));
      exitCode = 1;
    } else {
      const report = parseReport(appProbe);
      if (!report || report.__parseError) {
        console.error(`✗ self-test report was not valid JSON: ${report?.__parseError}`);
        console.error(`  raw: ${report?.__raw}`);
        exitCode = 1;
      } else {
        const envLimited = !drawWorks;
        console.log(
          `\n  runtime : ${report.elapsedMs} ms · page state=${appProbe.state}` +
            (envLimited && appProbe.state === 'fail'
              ? ' (expected — see environment note below)'
              : ''),
        );

        let failures = 0;
        let limited = 0;

        for (const check of report.checks) {
          const skip = envLimited && ENVIRONMENT_SENSITIVE_CHECKS.has(check.name);
          const mark = check.pass ? '✓' : skip ? '~' : '✗';
          const suffix = skip ? '  (environment-limited)' : '';
          console.log(`  ${mark} ${check.name.padEnd(24)} ${check.detail}${suffix}`);
          if (skip) limited += 1;
          else if (!check.pass) failures += 1;
        }

        const pageErrors = cdp.consoleErrors;
        if (pageErrors.length) {
          console.log(`  ! page console errors (${pageErrors.length}):`);
          for (const err of pageErrors.slice(0, 5)) console.log(`      ${err}`);
          failures += pageErrors.length;
        }

        // Chromium's own GPU diagnostics explain context loss that the page
        // can only observe as a symptom.
        const gpuLines = [...new Set(
          getStderr()
            .split('\n')
            .filter((l) => /GPU process exited|WebGL.*CONTEXT|context.*lost|Out of memory/i.test(l))
            .map((l) => l.trim().slice(0, 220)),
        )];
        if (gpuLines.length) {
          console.log(`  ! chromium GPU diagnostics (${gpuLines.length}):`);
          for (const line of gpuLines.slice(0, 5)) console.log(`      ${line}`);
        }

        const passed = failures === 0 && baselineOk;
        console.log('');
        if (envLimited) {
          console.log(
            `  note: ${limited} check(s) excluded — this device's Chromium cannot execute WebGL draws.`,
          );
          console.log('        Render validation must happen on the physical device.');
        }
        console.log(
          `${passed ? '✓ SMOKE TEST PASSED' : `✗ SMOKE TEST FAILED (${failures} failure(s))`}\n`,
        );
        exitCode = passed ? 0 : 1;
      }
    }
  } catch (err) {
    console.error('✗ smoke test error:', err instanceof Error ? err.message : err);
    exitCode = 1;
  } finally {
    cleanup();
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error('✗ smoke test crashed:', err);
  process.exit(1);
});
