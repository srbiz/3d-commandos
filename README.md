# Commandos: Behind Enemy Lines - browser prototype

A playable, independent 3D tactical-stealth prototype inspired by Pyro Studios' 1998 game. It is not a complete or exact recreation of the original 20-mission game, and its procedural WebGL graphics are not AAA photorealism. All images and 3D scenery in this project were created for this prototype rather than copied from the game.

## Playable Content

- Three Norway-based operations: Baptism of Fire, A Quiet Blow Up, and Blind Justice.
- Six researched specialists with different tools: Green Beret, Sniper, Marine, Sapper, Driver, and Spy.
- Patrol routes, sight cones, suspicion, alarms, health, stealth takedowns, ranged attacks, decoys, explosives, disguises, and extraction.
- A browsable dossier listing the names of all 20 original missions. The other 17 are archive entries, not playable levels.

## Controls

- Click an operative or portrait to select; click the terrain to move.
- Click a target or extraction zone to interact. On a touch screen, drag the battlefield to pan.
- `1`-`5`: select an operative. `Q`, `E`, `R`: use their three equipment slots (Tiny also has `T`: take/carry a fallen sentry's body — patrols that spot an unhidden body raise the alarm).
- `C`: crouch. `F`: approach/sabotage the target, then order extraction. `V`: toggle guard sightlines.
- `WASD` or arrow keys: pan. Scroll or use the on-screen buttons: zoom. `Space`: pause. `M`: mute/unmute the synthesized sound effects.

## Run

Requires Node.js 24+ (the Capacitor 9 CLI enforces it).

```bash
npm install
npm run dev
```

Production check: `npm run build` (or `npm run typecheck` for TypeScript only).

## Mobile browser audit

`npm run audit:mobile` (dev server must be running) drives the game in the
bundled Chromium (`@sparticuz/chromium` + `playwright-core` — no separate
browser download) across three phone viewports — 412×915 portrait,
360×640 small, 844×390 landscape — using touch input. It exercises squad
selection, move orders, sightline/zoom controls, the help / operations /
archive / pause / store panels, the rewarded-ad toast, tool selection and
the mission action button, then checks layout health: horizontal overflow,
command dock below the fold, panel/dock overlap, and touch targets under
40px. Screenshots plus a JSON report land in `audit/` (gitignored).

This audit drove the mobile fixes (short-height landscape layout, ≥40px
touch targets, toast z-index, store close returning to the pause menu,
pinch-to-zoom, viewport/safe-area hardening); all three passes currently
report zero findings. Blocked Google Fonts requests are the only
environmental noise in an offline sandbox.

## Android build (Capacitor)

The game ships as a Capacitor Android project under `android/` with
`appId com.govindbhumkar.commandos`. Web assets are built with Vite (single-file
bundle) and synced into the native shell:

```bash
npm run android:sync   # vite build + cap sync android
npm run android:open   # open the project in Android Studio
npm run android:run    # sync + deploy to a connected device/emulator
```

Requirements: Android Studio with SDK 37, JDK 21+, and a device/emulator on
API 26+ (`minSdkVersion` in `android/variables.gradle`).

Notes:

- `npm install` uses `legacy-peer-deps` (`.npmrc`) because
  `capacitor-plugin-cdv-purchase` has not widened its `@capacitor/core` peer
  range to Capacitor 9 yet; the plugin itself is Capacitor-native.
- The Android manifest carries the AdMob application ID in
  `android/app/src/main/res/values/strings.xml` (`admob_app_id`).

## Monetization

All monetization lives in `src/monetization/` and is inert in the browser, so
`npm run dev` behaves exactly as before.

| Feature | Where it is wired |
| --- | --- |
| Top adaptive banner | Shown at startup (`ads.ts` → `showTopBanner`, `BannerAdPosition.TOP_CENTER`). The shell shifts down by the measured banner height so the top bar stays visible. |
| Interstitial | Preloaded at startup; shown by `deploy()` between missions (select / retry / next operation). Skipped when nothing is loaded or after "Remove Ads". |
| Rewarded ad | Pause menu → **WATCH AD — SQUAD RESUPPLY**: grants a full health + ammo resupply for the squad (new `resupply` command in `GameScene`). |
| In-app purchases | Pause menu → **FIELD ARMORY (STORE)**: Remove Ads, Supporter Pack (non-consumables) and Field Supplies (consumable — applies the same resupply when purchased). Restores purchases from Google Play. |

### Ad units (test IDs by default)

`src/monetization/adUnits.ts` ships Google's official sample IDs with
`ADS_IN_TEST_MODE = true`, so every format renders test creatives with no
AdMob account. Before release:

1. Create an app plus banner / interstitial / rewarded units in AdMob.
2. Replace the IDs in `src/monetization/adUnits.ts` **and**
   `admob_app_id` in `android/app/src/main/res/values/strings.xml`
   (the application ID, not an ad unit ID).
3. Set `ADS_IN_TEST_MODE = false`.

EU/EEA consent is handled at startup through the plugin's UMP flow
(`requestConsentInfo` / `showConsentForm`); it is a no-op elsewhere.

### In-app purchases (Google Play Billing)

Products are defined in `src/monetization/products.ts` and must be created
with the same IDs in Play Console for `com.govindbhumkar.commandos`:

| Product ID | Type | Effect |
| --- | --- | --- |
| `commandos_remove_ads` | Non-consumable | Removes the banner immediately and disables interstitials forever (persisted locally). |
| `commandos_supporter` | Non-consumable | Supporter entitlement (shown as OWNED in the armory). |
| `field_supplies` | Consumable | Queues a squad resupply; applied in-game on the next frame. |

Billing only works once the app is uploaded to a Play Console track
(internal testing is enough) — local installs report the products as
unavailable. Purchases are acknowledged via `transaction.finish()`; owned
state is mirrored to `localStorage` so entitlements survive restarts.

### AdMob mediation (Meta, InMobi, Unity Ads)

`android/app/build.gradle` adds the current bidding adapters:

```gradle
implementation 'com.google.ads.mediation:facebook:6.22.1.0'   // Meta Audience Network
implementation 'com.google.ads.mediation:inmobi:11.6.0.0'
implementation 'com.google.ads.mediation:unity:4.22.0.0'
```

`@capacitor-community/admob` links the **GMA Next-Gen SDK**, which contains
every class the adapters need, so the build also excludes the legacy
`play-services-ads` / `play-services-ads-lite` artifacts globally to avoid
duplicate-class errors (Google's prescribed setup — see the
[Next-Gen mediation guide](https://developers.google.com/admob/android/next-gen/mediation)).
All adapter and third-party SDK artifacts (Meta Audience Network SDK,
InMobi Kotlin SDK, Unity Ads SDK) resolve from the default `google()` +
`mavenCentral()` repositories.

To activate demand (SDKs alone serve nothing):

1. Create accounts/placements in the Meta Audience Network, InMobi and Unity
   dashboards; enable test mode while developing.
2. In AdMob → Mediation, create a group for each ad format, add the three
   sources as **bidding** partners, and map your placement/account IDs.
3. Add each network to your GDPR and US-state ad-partners lists in AdMob.
4. Publish an `app-ads.txt` with the networks' authorized-seller entries.
5. Bump adapter versions together when updating — they are published on
   Google's Maven repo and track the GMA SDK releases.

Google keeps the legacy SDK in maintenance mode until mid-2027, after which
new adapters target Next-Gen directly; the exclusion above stays valid.

## Research

Mission names, historical theaters, objectives, squad makeup, and specialist roles were checked against [Giant Bomb's game entry](https://www.giantbomb.com/commandos-behind-enemy-lines/3030-12328/) and [IGN's Commandos guide](https://www.ign.com/wikis/commandos-behind-enemy-lines/Commandos:_Behind_Enemy_Lines_part_2). The playable layouts and mechanics here are simplified interpretations, not the original game's maps or code.