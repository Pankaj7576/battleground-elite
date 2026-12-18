# BATTLEGROUND ELITE

A realistic 3D first-person shooter for Android, built with **Three.js +
TypeScript + Vite + Capacitor**, packaged into a native APK by **GitHub
Actions**.

> **Status: Phase 0 — scaffold complete.** This repository currently contains
> the engine skeleton, a training-ground test scene, the loading/title/HUD
> screens, the test harness and the APK build pipeline. Gameplay (movement,
> weapons, bots, maps, modes) arrives in later phases and is *not* implemented
> yet.

---

## 1. Requirements

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20+ (26 tested) | `node --test` runs the unit suite directly |
| npm | 10+ | `npm ci` is deliberately **not** used — see §7 |
| Chromium/Chrome | any recent | only for the optional smoke test |
| Java 21 + Android SDK | only for CI | **not** needed locally to develop |

You do **not** need Unity, Blender, the Android SDK or Gradle installed to work
on this project. The APK is built in the cloud.

### Scripts call `node` directly

Every npm script invokes its tool as `node node_modules/<pkg>/bin/<file>`
rather than relying on `node_modules/.bin` shims. This is intentional: on the
Android/Termux runtime this project is developed on, `/usr/bin/env` does not
exist, so any `#!/usr/bin/env node` shebang fails to execute. Calling `node`
explicitly works everywhere.

---

## 2. Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

Append flags to the URL to change behaviour:

| Flag | Effect |
|---|---|
| `?selftest=1` | skip menus, auto-start, publish a self-test report |
| `?stats=1` | show the FPS / resolution corner |
| `?quality=low\|medium\|high` | force a render quality tier |

---

## 3. Commands

```bash
npm run dev          # Vite dev server on 0.0.0.0:5173
npm run preview      # preview the production build on 0.0.0.0:4173
npm run typecheck    # tsc --noEmit (also: npm run check)
npm test             # unit tests  (node --test tests/unit/)
npm run test:smoke   # headless WebGL smoke test
npm run test:all     # typecheck-free combo: unit tests + smoke test
npm run build        # typecheck + production bundle → dist/
npm run cap:sync     # copy dist/ into the Android project
```

---

## 4. Testing

### Unit tests — `npm test`

Pure-logic tests that run in Node with no browser, covering the modules whose
behaviour is deterministic and DOM-free:

- **`Time`** — fixed-timestep accumulation, delta clamping (background/resume),
  step caps, backwards clocks, FPS sampling.
- **`EventBus`** — subscribe/unsubscribe, isolation between events, a listener
  throwing or unsubscribing *during* dispatch, the injected error sink.
- **`config`** — quality-tier ordering, render scales ≤ 1.0, ADS vs hip-fire
  FOV, pitch clamp, collision-layer bit uniqueness, fog ordering.

### Smoke test — `npm run test:smoke`

Boots the **production bundle** in headless Chromium, renders real frames, and
asserts on a report published by an in-page harness (`src/engine/SelfTest.ts`).

The driver (`tools/smoke.mjs`) talks to Chromium over the **Chrome DevTools
Protocol** using Node's built-in `WebSocket` — no puppeteer/playwright, whose
bundled browsers cannot be installed on this runtime.

Checks: WebGL2 context, context liveness, texture budget, scene populated,
lighting rig, frames rendered, camera transform validity, clean boot, no
runtime errors.

#### The baseline draw probe

Some environments cannot execute WebGL draws at all. On the Android device
this project is developed on, Chromium's GPU process **SIGSEGVs on the first
`drawArrays`** — across every Chromium binary, every ANGLE backend and every
sandbox flag combination tried. Shader *compilation* succeeds and `clear()`
survives; drawing geometry does not.

So the smoke test **self-calibrates**. It first loads an in-memory baseline
probe that draws a single triangle:

- **baseline draws OK** → the environment is trustworthy → `context-alive` is
  enforced strictly;
- **baseline crashes** → `context-alive` is reported with `~` and excluded from
  the verdict, and every other check is still enforced.

The verdict therefore always reflects what *this code* got wrong, never what
the sandbox cannot do. When the environment is limited the run prints an
explicit notice that render validation must happen on a physical device.

Override the tier under test with `BE_SMOKE_QUALITY=low|medium|high`, and the
browser with `BE_CHROMIUM=/path/to/chrome`.

---

## 5. Android build

### Recommended: CI (no local toolchain needed)

```bash
git push origin main
```

GitHub Actions (`.github/workflows/android-build.yml`) then:

1. **`test` job** — typecheck → unit tests → production build → smoke test,
   and uploads the web bundle;
2. **`build` job** (only if `test` passed) — sets up Java 21 + Android SDK 35,
   runs `cap sync`, **verifies the manifest is locked to landscape**, runs
   `./gradlew assembleDebug`, reports the APK size, and uploads
   `battleground-elite-debug-apk` as an artifact (retained 14 days).

Download it from the workflow run's **Artifacts** section, then sideload it on
the phone.

> The repository must stay **public** for Actions minutes to remain free and
> unlimited.

### Local (requires Java + Android SDK)

```bash
npm install
npm run build
npm run cap:sync
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

### Orientation

`android/app/src/main/AndroidManifest.xml` locks the activity to
`android:screenOrientation="landscape"`, and CI fails the build if that ever
regresses. `configChanges` includes `orientation|screenSize`, so the WebView is
**not** restarted when the device rotates — essential for a game.

---

## 6. Project structure

```
battleground-elite/
├── .github/workflows/android-build.yml   CI: test job → APK job
├── index.html                            shell: canvas, loading, title, HUD, error
├── public/                               static assets (maps, weapons, audio …)
├── src/
│   ├── main.ts                           boot: flags → engine → screens
│   ├── config/constants.ts               player, FOV, quality tiers, atmosphere
│   ├── engine/
│   │   ├── Engine.ts                     lifecycle + render loop
│   │   ├── Renderer.ts                   WebGL2 surface, resize/DPR, quality
│   │   ├── Time.ts                       fixed timestep + accumulator
│   │   ├── EventBus.ts                   typed pub/sub (dependency-free)
│   │   ├── SelfTest.ts                   in-page harness → JSON report
│   │   └── diagnostics.ts                runtime error capture
│   ├── scene/TestScene.ts                ground, sky dome, lights, props
│   ├── player/CameraRig.ts               yaw/pitch FPS camera + idle sway
│   ├── input/TouchLook.ts                drag-to-look + keyboard fallback
│   └── ui/screens.ts, styles.css         loading / title / HUD / error
├── tests/unit/*.test.ts                  node:test suites
├── tools/smoke.mjs                       CDP driver + baseline probe
└── android/                              Capacitor project (landscape)
```

**Dependency direction:** `main → engine → subsystems`. Subsystems never import
each other sideways; `EventBus` takes its error sink by injection so it stays
dependency-free and unit-testable in plain Node.

---

## 7. Known constraints

- **Storage** — keep the APK small; the bundle is currently ~137 KB gzipped.
  No large assets are downloaded in Phase 0.
- **No local Android build** — every APK depends on GitHub Actions.
- **No local 3D authoring** — assets must come from CC0 libraries or be
  generated procedurally (Phase 0 uses procedural canvas textures only).
- **Headless WebGL draws are broken on the dev device** — see §4. Frame-rate
  numbers measured under SwiftShader are meaningless for real-device
  performance anyway; profile on hardware.
- **`npm ci` is not used** — it trips an npm optional-dependencies bug on this
  runtime (npm/cli#4828). Use `npm install`.

---

## 8. Roadmap

| Phase | Scope |
|---|---|
| **0 (done)** | scaffold, test scene, screens, tests, APK pipeline |
| 1 | player controller, touch joystick + look pad, physics |
| 2 | weapons, recoil, reload, ADS, damage, HUD |
| 3 | bot perception, AI, navigation |
| 4–5 | training map, Team Deathmatch |
| 6–8 | city / military base maps, Search & Destroy, Battle Royale |
| 9–11 | desert & seaport maps, audio/FX, optimisation |
| 12 | online multiplayer |

Multiplayer is deliberately deferred: `src/net/` will expose an `INetClient`
interface so offline bots and future remote players share one code path.
