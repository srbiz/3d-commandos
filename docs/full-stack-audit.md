# Full-Stack Game Audit — 3d-commandos

**Date:** 2026-12-19 · **Branch:** `arena/9bf9a5b0-3d-commandos` (PR #1)
**Scope:** gameplay, content, UI/UX, audio, meta systems, monetization, performance, engineering practices.
**Method:** full code review of the repo (~3.1k LOC TS/TSX), automated mobile audit results, plus internet research into the original *Commandos: Behind Enemy Lines* (1998), genre-sibling open-source games, and candidate libraries.

---

## 1. Executive summary

The prototype is a genuinely playable real-time tactics stealth game: all six specialists are implemented with three tools each, guard AI has patrol/vision/suspicion/alarm states, missions have objectives and extraction, and the Android monetization stack (AdMob + IAP + mediation) is complete. The mobile audit closed with **0 findings** across three viewports.

The biggest gaps, in order of player impact:

1. **No audio at all** — no SFX, no music, no UI sounds (zero audio code or assets in the repo).
2. **Shallow stealth loop vs. the original** — no body hiding/body discovery, no noise-hearing, no two-zone vision, no "halt!" capture behavior, no garrison reinforcements.
3. **Only 3 of 20 missions** are playable; no progress persistence, unlocks, or achievements.
4. **No tutorial** and no settings panel (volume, difficulty, quality).
5. **Engineering gaps** — zero unit tests, no CI, no lint/format, no PWA manifest, no analytics/crash reporting.

---

## 2. Current stack inventory (what exists)

### 2.1 Technology

| Layer | Status |
|---|---|
| Frontend | React 19 + Vite 7.3.8 + Tailwind 4, single-file build (1.05 MB / 287 KB gzip) |
| 3D | three.js 0.187, procedural low-poly world (`world.ts` 798 LOC), grid A* pathfinding, raycast picking |
| Game logic | `GameScene.tsx` (1,001 LOC): units, guards, detection, camera, tools |
| Mobile | Capacitor 9 Android, adaptive layout + pinch-zoom, automated audit (`npm run audit:mobile`, 0 findings) |
| Monetization | AdMob banner/interstitial/rewarded (Next-Gen SDK), 3 IAP SKUs, Meta/InMobi/Unity mediation, UMP consent |
| Build/QA | `tsc` typecheck, production build, playwright-core + sparticuz Chromium smoke/audit |

### 2.2 Gameplay systems implemented

- **6 specialists** (Tiny/Duke/Fins/Inferno/Tread/Spooky) × 3 tools each; **all 10 tool types wired**: knife, syringe, pistol, sniper, decoy, charge, medkit, disguise, dive, crouch.
- **Guard AI**: waypoint patrols, facing-based vision cone (dot ≥ 0.76 + line-of-sight), suspicion meter → alarm, alarm = chase + ranged damage, decoy lure investigation (8 s).
- **Actions**: click-to-move with A* + obstacle avoidance, silent takedowns, ranged shots with ammo/range/LOS checks, timed charge with progress bar, extraction ring, medkit AOE heal, disguise/dive/crouch stealth modifiers.
- **Flow**: operations picker (3 playable / 20 archive), briefing, help, pause, store, outcome, toast HUD, rewarded resupply.
- **Monetization**: interstitial on every `deploy()`, rewarded pause-menu resupply, consumable `field_supplies`, entitlements persisted to localStorage.

### 2.3 Verified gaps (code-level evidence)

| Gap | Evidence |
|---|---|
| No audio | zero hits for audio/sound/music/AudioContext in `src/`, `index.html`, `package.json`; `public/` has only images |
| No tests | no `*.test.*` / `*.spec.*` files; no test script |
| No CI / lint | no `.github/`, no eslint/prettier config, no lint script |
| No PWA | no `manifest.webmanifest`, no service worker, no install prompt |
| No progress persistence | localStorage only in `iap.ts` (entitlements/supply); mission progress, unlocks, best times — none |
| No body mechanics | `killGuard()` drops the body in place; guards never notice corpses |
| No noise events | gunshots/explosions trigger alarm only because `shoot()`/`addBlast()` call `triggerAlarm()` directly — guards don't *hear* things at distance |
| No instancing | 0 `InstancedMesh` in `world.ts`; trees/bushes/props are individual meshes with shadows |
| Interstitial cadence | `showInterstitialAd()` fires on every `deploy()` — no min-interval/cap (AdMob policy recommends ≥30–60 s spacing) |
| Accessibility | 26 aria attributes + `prefers-reduced-motion` present (good), but no keyboard-only play path for the 3D canvas |

---

## 3. Feature matrix vs. the original *Commandos: Behind Enemy Lines*

Research sources: [Wikipedia](https://en.wikipedia.org/wiki/Commandos:_Behind_Enemy_Lines), [GameFAQs guide](https://gamefaqs.gamespot.com/pc/63451-commandos-behind-enemy-lines/faqs/81342), [Rock Paper Shotgun retrospective](https://www.rockpapershotgun.com/wot-i-think-commandos-behind-enemy-lines).

| Original mechanic | Our status | Notes |
|---|---|---|
| Six specialists with unique toolkits | ✅ | faithful role mapping (Green Beret/Sniper/Marine/Sapper/Driver/Spy) |
| Knife / lethal injection takedowns | ✅ | syringe currently *kills* like the knife — original is KO + handcuff option |
| Decoy lure | ✅ | original lasts ~25 s and *freezes* cones; ours is 8 s investigate-and-return |
| Sniper rifle w/ limited ammo | ✅ | |
| timed charge / sabotage | ✅ | |
| first-aid (medkit) | ✅ | Tread only; original: Driver **and** Sniper/Spy sometimes |
| diving (Marine) | ✅ | shoreline-gated |
| disguise (Spy) | ⚠️ | no **officer rank** who sees through uniforms |
| vision cones | ⚠️ | single-zone cone; original has **two zones** (close = always spotted, far = only if standing) |
| spotted → "Halt!" / capture attempt | ❌ | ours immediately accumulates suspicion → alarm |
| enemies investigate **dead bodies** | ❌ | corpses are permanent, never discovered |
| enemies **hear** gunshots/explosions (distance-based) | ❌ | alarm is instant/global instead |
| **carry & hide bodies** (Take Object) | ❌ | highest-value stealth gap |
| garrisons (flags) deploy reinforcements on alarm | ❌ | alarm only speeds up existing guards |
| instant-fail-on-alarm missions | ❌ | one design lever unused |
| stones/cigarette packs as generic throwables | ❌ | decoy is Tiny-only |
| harpoon gun (Marine, silent ranged) | ❌ | Fins has only knife + dive |
| mantrap/bear trap (Sapper) | ❌ | Inferno has only charge + knife |
| Spy **Distract** (hold a guard's FOV) while uniformed | ❌ | |
| wire cutting (Sapper fences) | ❌ | fences are pure decoration/obstacles |
| move barrels / bury in snow | ❌ | |
| vehicles, MG nests, tanks | ❌ | Driver has no vehicle to drive |
| enemy ranks (soldier/sergeant/officer) | ❌ | all guards identical |
| footprints in snow | ❌ | (needs a snow map first) |
| mission fails if **any** commando dies | ⚠️ | ours fails only when all are down (more forgiving — a difficulty option) |
| 20-mission campaign | ⚠️ | 3 playable, archive shows all 20 names |
| briefing with map annotations | ⚠️ | text-only briefing, no map sketch |

---

## 4. Proposed new skills / abilities

Each proposal lists the integration point so it can be implemented without re-architecting.

### P1 — high value, low/medium effort

| # | Skill | Who | Design | Integration |
|---|---|---|---|---|
| S1 | **Carry body** (`take`) | Tiny (any, one at a time) | Click a corpse → unit picks it up (slower move), drop at target point; bodies in "hidden" state (off-map or inside building radius) are never discovered | new `ToolId "take"`; `completePending` action `carry`; guard discovery loop checks only `!carried && !hidden` corpses |
| S2 | **Harpoon** (`harpoon`) | Fins | Silent ranged one-shot, range ~7 (shorter than sniper 21 / pistol 9.5), unlimited but slow reload (4 s cooldown) | mirror `shoot()` with `silent: true` (no `triggerAlarm()`), add cooldown field |
| S3 | **Bear trap / mantrap** (`trap`) | Inferno | Place on ground; first guard crossing radius 0.8 dies silently; recoverable; bodies still discoverable | new pending action like `charge` but trigger-on-enter in `updateGuard` |
| S4 | **Spy distract** (`distract`) | Spooky (disguised) | Target a guard → his cone freezes in a chosen direction for ~10 s (no suspicion gain while held) | extend `updateGuard`: `guard.holdUntil` + fixed facing; requires `unit.disguised` |
| S5 | **Stone throw** (`stone`) | anyone | Throwable pebble at click point → noise event that pulls cones within 8 u for 4 s (cheap universal diversion) | new `noise(position, radius, duration)` system — also powers S6 and hearing (§5) |
| S6 | **Sleep dart / KO instead of kill** | Spooky | Syringe = non-lethal KO + optional handcuff (guard `state: "ko"`); discoverable if seen un-handcuffed | `killGuard(silent)` → `neutralize(guard, lethal: boolean)`; add `guard.ko` state |

### P2 — medium effort, expands tactical depth

| # | Skill | Who | Design |
|---|---|---|---|
| S7 | **Grenades** | Inferno | Arc to click point, kills in radius, **loud** (noise event → alarm if near garrison) |
| S8 | **Wire cutters** | Inferno | Cut a fence segment → creates a path gap (world obstacle removed + nav grid update) |
| S9 | **SMG burst** | Tread | 20-round automatic fire: suppresses (guards in cone duck/stop moving) rather than precise kills |
| S10 | **Officer uniform steal** | Spooky | Loot a knocked-out officer for a uniform that fools *everyone* (regular uniform only fools soldiers) — ties into S6 |
| S11 | **First-aid cross-role** | Duke (if no Tread) | Mirrors original: Sniper carries 3 medkit doses when Driver absent |
| S12 | **Operate MG nest / vehicle** | Tread | Enter a fixed emplacement → wide firing cone; simplest version: stationary turret mode with ammo |

**Recommendation:** ship S1–S6 first — they complete the stealth loop the genre is known for (body management + non-lethal + universal noise), and all six reuse existing patterns (`ToolId`, `move(..., pending)`, `completePending`, guard states).

---

## 5. Enemy AI depth (beyond new player skills)

1. **Two-zone vision cone** — light-green inner ring (0–2.5 u: spotted regardless of stance) + outer ring (stance-based: standing = spotted, crouched = hidden). Replaces today's single range table (`diving 0.55 / disguised 1.35 / crouched 3.55 / standing 5.85`).
2. **Spot → Halt → fire escalation** — first contact orders capture ("Halt!"), only fires on non-compliance or hostile acts; makes detection survivable and tense instead of instant damage.
3. **Body discovery** — patrol pathing checks corpse positions within cone → investigates → alarm (with a short shout cue). Enables S1.
4. **Distance-based hearing** — `noise(pos, radius)` events: gunshots radius 14, charge 18, stone/decoy 8. Alarm only if noise near guards/garrison; replaces the current global `triggerAlarm()` from every shot.
5. **Garrison reinforcements** — on alarm, spawn a squad from a marked flag/bunker once per mission (bounded, e.g. +3 guards).
6. **Enemy ranks** — officer (immune to plain uniform, pistol), sergeant (MG nests), soldier (rifle). Cheap data change: `Guard.rank` + vision/disguise rules.
7. **Search pattern** — on alarm, guards sweep last-known-position sectors instead of beelining the nearest unit forever.
8. **Difficulty presets** — Casual (no instant-fail, slower suspicion) / Veteran (original rules: any death fails, alarm = harder) / Elite (alarm = instant fail, footprints in snow).

---

## 6. Content & meta systems

| Item | Proposal |
|---|---|
| Missions | Grow3 → 6 → 12 → 20; each `Mission` already supports `squad`, `guardCount`, `target`, `required` — new maps are `world.ts` layout variants (or a data-driven map format: spawn tables + obstacle list) |
| Progression | `localStorage` save: unlocked missions, best time / no-alert rating, stars (e.g. "no alarms", "all survived"), archive read-through |
| Tutorial | **Boot Camp** mission (operation-shadow's pattern): staged prompts — select, move, vision toggle, knife, objective, extract — using existing toast + tool-instruction UI |
| Settings panel | master/SFX/music volume, quality preset (shadow on/off, DPR cap), camera invert, difficulty, key remapping |
| Minimap | corner canvas rendering guards/units (only when V is on) — shadow-six's notebook minimap is the reference implementation |
| Achievements | "Ghost" (finish with 0 suspicion), "Cleaner" (0 bodies discovered), "Collector" (20 missions) — drive rewarded-share moments |
| Briefing map sketch | annotated top-down still of the map in the briefing modal (reuse operations art pipeline) |

---

## 7. Audio — the single biggest missing feature

Nothing exists today. Two viable approaches:

| Approach | Library | Pros | Cons |
|---|---|---|---|
| **A. Positional sample playback** | three.js `AudioListener`/`PositionalAudio` + Web Audio buffers (or [Howler](https://github.com/goldfire/howler)) for UI | real recorded SFX feel; distance-panned gunshots/alarm are core to stealth fantasy | needs asset sourcing (CC0 packs: Kenney, Poly Haven audio, freesound CC0) → bundle size (mitigate: streaming + singlefile caveat — may need to drop `vite-plugin-singlefile` for audio, or lazy-load per mission) |
| **B. Fully procedural synthesis** | [Tone.js](https://github.com/Tonejs/Tone.js) or raw Web Audio | zero asset bytes — fits the single-file bundle perfectly; used by open-source refs [warlord-game](https://github.com/saptak69/warlord-game) and [Shoot_Game](https://github.com/Snigdha-0210/Shoot_Game) | synthesized gunshots/alarm are serviceable but less atmospheric; ambient music needs care |

**Recommended:** hybrid — procedural UI/clicks/alarm via Web Audio (no assets), plus a *small* set of CC0 one-shots (shot, explosion, footsteps) lazy-loaded per mission if the single-file constraint is relaxed. Sound events also feed the **hearing system** (§5.4): play the sound *and* emit `noise()` — one system, two payoffs.

**Must-haves:** alarm siren, gunshot, explosion, knife swoosh, body thud, UI click/hover, tense loop music + stinger on alarm, "Halt!" voice barks (CC0/CC-BY samples or TTS-generated).

---

## 8. Performance & rendering

- **No instancing** — `world.ts` builds every tree/bush/rock as a separate mesh with `castShadow`. Convert vegetation and repeated props to `THREE.InstancedMesh` (expect large draw-call cuts on mobile; the shadow pass doubles the win).
- **Audit `renderer.info`** — expose `renderer.info.render.calls/triangles` in a debug overlay; add a budget gate to the mobile audit script (e.g. warn > 300 calls).
- **Shadows** — consider single directional shadow with tighter frustum on mobile preset; `quality` tier (low/medium/high) like shadow-six's `?preset=` param.
- **Textures** — `roof-metal.jpg` etc. are loaded full-res; generate mipmaps + cap DPR (`Math.min(devicePixelRatio, 2)` — check current renderer setting).
- **Bundle** — 287 KB gzip single file is healthy; adding audio/Tone.js (~40 KB) stays fine, full sample packs would not.

---

## 9. Monetization review (post-integration)

Working: UMP consent → init → adaptive banner, interstitial per deploy, rewarded resupply,3 SKUs, mediation adapters + Next-Gen exclusions.

Improvements:
1. **Interstitial cadence cap** — enforce ≥ 60 s (and ≥ 1 gameplay event) between interstitials; Google policy favors "app-open or natural transition" cadence; every `deploy()` can backfire with Play policy warnings.
2. **Ad frequency on rewarded** — cap rewarded to e.g. 3/day per device with a "next transmission in mm:ss" cooldown (increases perceived value + eCPM quality).
3. **Store copy on web** — currently "ANDROID ONLY" buttons; add a QR/"Get on Google Play" path once a Play listing exists.
4. **Analytics on paywall** — track store opens vs purchases (see §10 analytics).

---

## 10. Engineering & full-stack practices

| Area | Current | Recommendation |
|---|---|---|
| Unit tests | none | **Vitest** for pure logic extracted from `GameScene` (A*, detection math, tool effects, economy/entitlements). First targets: `findPath`, `blocked/lineClear`, suspicion/ alarm transitions, `iap.ts` entitlement reducer |
| E2E | mobile audit script (manual) | keep `audit:mobile`; add 1 happy-path scenario (deploy → objective → extract → outcome) as a CI smoke |
| CI | none | GitHub Actions: `typecheck + build + vitest` on PR; run audit script as scheduled/nightly job |
| Lint/format | none | ESLint (typescript-eslint) + Prettier, or Biome for one-tool speed |
| PWA | none | `manifest.webmanifest` + icons + service worker (workbox or vite-plugin-pwa) → installable, offline shell; big for mobile retention |
| Analytics | none | lightweight privacy-friendly sink (Plausible/PostHog/Mixpanel) — funnel: tutorial start, mission fail rate, store open, ad watch, purchase |
| Crash reporting | none | Sentry browser + Capacitor |
| i18n | EN only | react-i18next when needed; game text is already centralized in `data.ts` (easy) |
| Backend | none (static) | optional later: leaderboards/achievements via Supabase/Firebase; not needed for core loop |
| iOS | not configured | `npx cap add ios` when ready — monetization code is already Capacitor-gated |
| Security | static app | no backend surface; keep `.npmrc`/lockfile hygiene (already clean, `npm audit` = 0) |

---

## 11. Reference repos & libraries

### Directly relevant projects

| Repo | Why it matters |
|---|---|
| [jaher/shadow-six](https://github.com/jaher/shadow-six) | **three.js remake of Commandos BHE** (r186):29 missions, body carrying, knapsack inventory, save/load, notebook minimap, quality presets, audio, thousands of V8/Chromium unit tests + CI. The single best feature/quality benchmark for this genre on the web |
| [mosheharary/operation-shadow](https://github.com/mosheharary/operation-shadow) | Browser RTS squad stealth (R3F/Next): Boot Camp tutorial, campaign saves, planning mode, difficulty, settings/key remapping — blueprint for our meta systems |
| [Snigdha-0210/Shoot_Game](https://github.com/Snigdha-0210/Shoot_Game) | three.js stealth shooter; Web Audio synthesis patterns, quality presets |
| [saptak69/warlord-game](https://github.com/saptak69/warlord-game) | three.js + Tone.js procedural audio (zero audio files) — pattern for §7 approach B |

### Libraries

| Library | Use case | License | Notes |
|---|---|---|---|
| [yuka](https://github.com/Mugen87/yuka) (npm `yuka`) | Game AI: FSM, goal-driven agents, steering, perception w/ memory, triggers, JSON save/load of agent state | MIT | Engine-agnostic; ideal for guard state refactor (patrol/investigate/search/chase/engage). Needs `@types/yuka` |
| [recast-navigation](https://github.com/isaac-mason/recast-navigation-js) (npm) | WASM Recast/Detour navmesh + crowds, `@recast-navigation/three` glue | MIT | Only worth it if maps outgrow the grid A* (grid is fine for current scale) |
| [three-pathfinding](https://github.com/donmccurdy/three-pathfinding) (npm) | Navmesh path queries for three.js | MIT | Alternative to above; requires authored navmesh export |
| [Tone.js](https://github.com/Tonejs/Tone.js) / [Howler](https://github.com/goldfire/howler) | Procedural / sample audio | MIT | see §7 |
| [vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa) | PWA manifest + service worker | MIT | drop-in for installability/offline |
| [vitest](https://github.com/vitest-dev/vitest) | Unit tests (Vite-native) | MIT | pairs with existing setup |
| Quaternius / Kenney / Poly Haven / ambientCG | CC0 characters, props, textures, audio | CC0 | shadow-six and operation-shadow both build on these |

---

## 12. Prioritized roadmap

### P0 — foundation (next)
1. **Audio system** (§7) — procedural core + alarm/gunshot/explosion; wire sound events into `noise()`.
2. **Body carry + body discovery** (S1 + §5.3) — completes the stealth loop.
3. **Mission progress + unlocks** in localStorage; outcome screen shows rating (time, alarms).
4. **Boot Camp tutorial** mission using existing toast/tool-instruction UI.

### P1 — depth
5. Noise-based hearing for guards (§5.4) + de-globalize alarm.
6. Two-zone vision + Halt/capture escalation (§5.1–5.2).
7. Skills S2–S6 (harpoon, trap, distract, stone, KO/handcuff).
8. Interstitial cadence cap (§9.1) + settings panel (volume/quality/difficulty).

### P2 — content & scale
9. Missions 4–6 with a data-driven map format; garrison reinforcement points.
10. Enemy ranks/officers; difficulty presets; minimap.
11. Instancing + quality presets + `renderer.info` budget in audit (§8).
12. PWA install/offline; Sentry; analytics funnel.

### P3 — engineering hardening
13. Vitest suite for extracted pure logic + GitHub Actions CI (typecheck/build/test).
14. ESLint/Prettier (or Biome); PR template.
15. iOS Capacitor target; i18n scaffold; backend leaderboards (optional).

---

*Audit performed by automated review + web research; findings verified against the code on `beba910`. Re-run the mobile audit anytime with `npm run audit:mobile`.*
