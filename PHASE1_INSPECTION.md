# BATTLEGROUND ELITE — Phase 1: Environment Inspection Report

Date: 2026-12-18
Status: **AWAITING APPROVAL** — no game code created yet.

---

## 1. Inspection Findings

### 1.1 Hardware / OS

| Item | Value |
|---|---|
| OS | Android 5.4.274 kernel, aarch64, bionic (no glibc) |
| CPU | 8 cores |
| RAM | 5.3 GB total, ~1.6 GB available, 4 GB swap (2.7 used) |
| Storage | 42 GB total, **3.5 GB free (92% full)** |
| Sudo | none |

### 1.2 Available toolchains

| Tool | Status |
|---|---|
| Node.js | ✅ v26.13.1 |
| npm | ✅ 12.2.3 |
| pnpm | ✅ 12.22.0 |
| Python | ✅ 3.14.10 |
| git | ✅ 2.56.1 |
| GitHub CLI (`gh`) | ✅ 2.105.0, authenticated as **Pankaj7576** |
| ffmpeg | ✅ 9.1 |
| gcc/g++ | ✅ clang 21.1.8 |
| cmake / make | ✅ 4.5.1 / 4.4.1 |
| Chromium headless | ✅ v159 (`chromium-browser`, `headless_shell`) |
| Java / javac | ❌ |
| Gradle (standalone) | ❌ |
| Android SDK / aapt / d8 / apksigner | ❌ |
| Blender / Godot / Unity | ❌ |
| rustc | ⚠️ present but **broken** (`librustc_driver` missing) |
| adb | ❌ |

### 1.3 Rendering capability (tested)

A live WebGL2 probe was run in headless Chromium:

```
WEBGL2: YES
renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)
max texture size: 8192
```

**Conclusion:** WebGL2 works locally via software rendering (SwiftShader). Good
enough for automated screenshots and functional tests — **not** for framerate
benchmarking (software raster is far slower than a real GPU).

### 1.4 Existing project proves the delivery pipeline

`projects/jungle-run-work` (Jungle Escape 3D) is a **working precedent** for
exactly what BATTLEGROUND ELITE needs:

- Stack: **Three.js 0.180 + Vite 6 + Capacitor 7**
- `npm run build` → `npx cap sync android` → Gradle
- **No local Java/Android SDK** — the APK is built by **GitHub Actions**
- Workflow: `.github/workflows/android-build.yml` (Node 20, Temurin Java 21,
  Android platform-35, `assembleDebug`)
- Repo: `github.com/Pankaj7576/JUNGLE-ESCAPE-3D` — **PUBLIC** (Actions = free,
  unlimited minutes)
- Build time: **~2 minutes**, artifacts retained 14 days
- Downloaded artifact: `projects/Jungle-Run-3D.apk` (10.9 MB) — verified to
  contain the bundled web build + glTF/FBX models
- Already exercises: `GLTFLoader`, skeletal animation, CC0 Quaternius FBX kit,
  procedural audio, swipe/touch input

**This pipeline is proven, free, and already automated. It is the backbone of
the recommendation.**

### 1.5 Libraries confirmed reachable on npm

| Package | Version | Purpose |
|---|---|---|
| `three` | 0.187.0 | renderer |
| `@dimforge/rapier3d-compat` | 0.21.0 | physics (WASM, also already on disk) |
| `colyseus.js` | 0.16.22 | future multiplayer |
| `@capacitor/android` | 7.4.3 | APK wrapper |

---

## 2. Technology Stack Recommendation

### 2.1 Options compared

| Option | Feasible here? | Verdict |
|---|---|---|
| **Three.js + WebGL2 + Capacitor** | ✅ Proven in this exact environment | **RECOMMENDED** |
| Unity | ❌ Not installed; no Java/Android SDK; ~5 GB download vs 3.5 GB free; licence | Rejected |
| Unreal | ❌ 100 GB+ install, no toolchain | Rejected |
| Godot | ❌ Not installed; Android export still needs Java + SDK (absent); no local editor; web export heavier than Three.js | Rejected |
| Babylon.js | ✅ Viable | Runner-up — larger bundle, smaller ecosystem than Three.js, and our precedent already uses Three.js |
| PlayCanvas | ⚠️ Cloud editor, account required, less code control | Rejected |
| Bevy (Rust) | ❌ `rustc` broken on this device | Rejected |
| libGDX / Defold | ❌ Both require Java | Rejected |

### 2.2 Recommended stack

```
Language        TypeScript (strict)
Renderer        Three.js 0.187 — WebGL2 / GLES 3.0
Build           Vite 6
Physics         @dimforge/rapier3d-compat 0.21 (WASM)
AI              Custom FSM + behaviour layer over waypoint graph
Audio           Three.js PositionalAudio + Web Audio API
Touch input     Custom virtual joystick + look-pad (no heavy lib)
Packaging       Capacitor 7 → Android WebView
Build/CI        GitHub Actions (public repo, free, ~2 min)
Testing         Headless Chromium + Vite preview (screenshots, WebGL2 asserts)
Version control Git → GitHub
```

**Why a custom engine core instead of a game framework:** the brief demands
clean, modular, documented code and a future online-multiplayer path. We build
a thin engine layer with a `NetEntity` abstraction so **offline bots and online
remote players are the same interface** — the multiplayer swap later becomes an
implementation change, not a rewrite.

---

## 3. Proposed Folder Structure

```
battleground-elite/
├── PHASE1_INSPECTION.md            ← this file
├── README.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── capacitor.config.json
├── .github/workflows/
│   └── android-build.yml           # CI: web build → APK artifact
│
├── public/                         # static assets (web-served)
│   ├── maps/                       # per-map glTF scenes + lightmaps
│   ├── weapons/                    # weapon glTF + textures
│   ├── characters/                 # player/bot rigs
│   ├── audio/                      # sfx + ambient loops
│   ├── ui/                         # hud sprites, fonts
│   └── textures/                   # shared PBR atlases
│
├── src/
│   ├── main.ts                     # bootstrap: config → engine → loop
│   ├── config/
│   │   ├── settings.ts             # quality tiers, sensitivity, audio
│   │   └── constants.ts
│   │
│   ├── engine/                     # framework-agnostic core
│   │   ├── Engine.ts               # lifecycle: init/update/dispose
│   │   ├── Time.ts                 # fixed timestep + accumulator
│   │   ├── Renderer.ts             # WebGL2, quality tiers, resize
│   │   ├── SceneRoot.ts
│   │   └── EventBus.ts
│   │
│   ├── physics/
│   │   ├── PhysicsWorld.ts         # Rapier world, step, raycasts
│   │   ├── bodies.ts               # collider factories
│   │   └── layers.ts               # collision groups (world/bullet/player)
│   │
│   ├── player/
│   │   ├── PlayerController.ts     # capsule motor, gravity, crouch
│   │   ├── CameraRig.ts            # FPS camera, ADS, recoil, sway
│   │   └── PlayerState.ts          # health, armour, alive
│   │
│   ├── combat/
│   │   ├── Weapon.ts               # base class
│   │   ├── weapons/*.ts            # per-weapon stats/behaviour
│   │   ├── Ballistics.ts           # hitscan + projectile, damage falloff
│   │   ├── Recoil.ts               # pattern + recovery
│   │   ├── Reload.ts
│   │   └── DamageSystem.ts         # armour, headshot multiplier, death
│   │
│   ├── ai/
│   │   ├── Bot.ts                  # entity wrapper
│   │   ├── Brain.ts                # FSM: patrol→engage→flank→retreat
│   │   ├── Perception.ts           # FOV, LOS raycast, hearing, difficulty
│   │   ├── Navigation.ts           # waypoint graph + path smoothing
│   │   └── aim/*.ts                # aim error model per difficulty
│   │
│   ├── modes/
│   │   ├── GameMode.ts             # abstract base
│   │   ├── TeamDeathmatch.ts
│   │   ├── BattleRoyale.ts         # ring, loot, shrink
│   │   └── SearchAndDestroy.ts     # rounds, bomb sites, buy phase
│   │
│   ├── maps/
│   │   ├── MapDefinition.ts        # metadata, spawns, objectives, nav
│   │   └── registry.ts
│   │
│   ├── input/
│   │   ├── InputManager.ts
│   │   ├── TouchJoystick.ts        # virtual stick
│   │   ├── LookPad.ts              # drag-to-look
│   │   └── TouchButtons.ts         # fire/aim/reload/jump/crouch
│   │
│   ├── audio/
│   │   ├── AudioDirector.ts        # pools, priority, ducking
│   │   └── SfxLibrary.ts
│   │
│   ├── ui/
│   │   ├── HUD.ts                  # health, ammo, minimap, hitmarker
│   │   ├── Menus.ts
│   │   └── TouchControls.ts
│   │
│   ├── net/                        # PHASE: future online
│   │   ├── INetClient.ts           # interface — offline impl = bots
│   │   ├── LocalClient.ts          # now
│   │   └── (ColyseusClient.ts)     # later
│   │
│   └── types/
│
├── tests/
│   ├── smoke.test.ts               # boots engine headless, asserts WebGL2
│   └── combat.test.ts
│
└── tools/
    ├── serve.mjs                   # local dev server
    └── screenshot.mjs              # headless Chromium capture
```

---

## 4. Required Dependencies

**Runtime**
- `three` — rendering
- `@dimforge/rapier3d-compat` — physics (WASM, no native build needed)

**Dev**
- `typescript`, `vite`
- `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`

**Explicitly avoided**
- Native/Rust/C++ addons (cannot be compiled here)
- Anything requiring Java locally (handled by CI)
- Paid APIs or services (none used)

---

## 5. Android Compatibility Strategy

1. **Web-first, APK-wrapped.** All gameplay is WebGL2 inside a Capacitor
   WebView. `hardwareAccelerated=true`, GLES 3.0 context.
2. **No local Android toolchain needed.** CI does the Gradle build. Locally we
   only need Node.
3. **Delivery:** push to `main` → Actions builds (~2 min) →
   `gh run download` → sideload the APK.
4. **Quality tiers** auto-detected from a startup benchmark (GPU string, device
   memory, measured frame time):
   - **Low** — 0.6 render scale, no shadows, 50 m fog, no postFX
   - **Medium** — 0.75 scale, blob/one shadow cascade, simple postFX
   - **High** — 1.0 scale, PCF shadows, full postFX
5. **Performance budget (mid-range target):** ≤ 200 draw calls, ≤ 400 k
   triangles on screen, 60 fps target / 30 fps floor, texture atlases, LOD,
   frustum culling, instanced meshes for repeated props.
6. **Controls:** left virtual joystick, right drag-to-look, contextual buttons
   (fire, ADS, reload, jump, crouch), adjustable size/opacity/sensitivity.
7. **Lifecycle:** pause/resume hooks, battery-friendly idle, audio focus loss
   handling, save settings to local storage.
8. **Orientation:** landscape (FPS convention) — the CI workflow currently
   forces portrait, so we will parameterise that step.

---

## 6. Development Roadmap

| Phase | Scope | Exit criteria |
|---|---|---|
| **0 — Scaffold** | Repo, TS, Vite, CI workflow, empty scene boots, APK artifact builds | APK installs and shows a rendered scene |
| **1 — Player core** | FPS camera, capsule controller, touch joystick + look pad, collision | Player walks a test room on device at 60 fps |
| **2 — Combat** | Weapon system, hitscan, recoil, reload, ADS, damage/death, HUD | Shooting a target range works with feel tuned |
| **3 — Bots** | Perception, FSM, navigation, aiming, spawning | 1 bot duels the player convincingly |
| **4 — Map 1 (training)** | Grey-box → dressed beach/island blockout | Playable TDM on one map vs 5 bots |
| **5 — TDM** | Teams, score, respawn, match flow | Full match start→finish |
| **6 — Maps 2–3** | Modern city, military base | Two more maps in rotation |
| **7 — S&D** | Rounds, bomb sites, buy phase | Mode playable |
| **8 — Battle Royale** | Ring shrink, loot, last-man-standing | Mode playable |
| **9 — Maps 4–6** | Desert, seaport, island final | All 6 maps present |
| **10 — Audio & FX pass** | Gun/footstep/ambient audio, muzzle flash, decals, particles, lighting | Feels and sounds complete |
| **11 — Optimisation** | Profiling, quality tiers, memory, battery | Stable 30–60 fps on mid-range |
| **12 — Multiplayer** | `INetClient` → Colyseus server, prediction, lag comp | 2 clients in one match |

Phase 0 is deliberately tiny so the APK pipeline is validated before any
gameplay risk is taken.

---

## 7. Technical Limitations (honest assessment)

1. **Storage: 3.5 GB free (92% full).** The hardest constraint. Texture and
   model budgets must be enforced; no 4 K textures, no uncompressed 30 MB glTF.
   Target **< 150 MB total APK**, assets compressed (Draco/meshopt + KTX2/Basis
   where practical). *Recommend cleaning up unused files before heavy asset
   authoring.*
2. **No local Android build.** Every APK depends on GitHub Actions. Public repo
   = free and unlimited; if the repo were made private, free minutes would be
   capped (~2 000/month).
3. **No Blender and no local 3D editor.** We cannot model bespoke assets here.
   All geometry must come from **CC0/open-source libraries** (Quaternius, KayKit,
   Kenney, Poly Haven, OpenGameArt) or be built procedurally in code.
4. **Local rendering is software (SwiftShader).** Frame-rate numbers measured
   here are meaningless for device performance. Real profiling must happen on
   the physical phone.
5. **No `adb`.** We cannot auto-install or logcat the device. Install and
   on-device testing are manual by the user.
6. **"Realistic" is bounded on mobile.** Photoreal is not achievable at 60 fps
   on a mid-range phone with a 150 MB budget. The realistic look will come from
   **good PBR materials, baked lighting/AO, strong art direction and postFX** —
   not from runtime GI. This must be scoped honestly.
7. **WebView variance.** Android WebViews differ by OEM/Chrome version;
   WebGL2 support is near-universal but driver bugs happen. Need a device test
   matrix.
8. **No native plugins.** Advanced features (custom codecs, native input,
   background services) can't be compiled here. Everything must stay in JS/WASM.
9. **`rustc` is broken** — no Rust/WASM toolchain, so Rapier must be used from
   its prebuilt npm WASM bundle (which it is).
10. **Bot AI ceiling.** Realistic-but-cheap bots need authored nav data per map;
    fully dynamic navigation is out of scope for this environment.

---

## 8. Decision Needed

Approve the stack (**TypeScript + Three.js + Rapier + Vite + Capacitor +
GitHub Actions**) and the folder structure above, and Phase 0 (scaffold +
validated APK pipeline) will begin.
