/**
 * AdMob application ID and ad unit IDs.
 *
 * The values below are Google's official sample IDs, so every format renders
 * test creatives without an AdMob account. Before release:
 *
 *   1. Create an app + banner / interstitial / rewarded units in AdMob.
 *   2. Replace the IDs here (and `admob_app_id` in
 *      `android/app/src/main/res/values/strings.xml` — that one must be the
 *      AdMob *application* ID, not an ad unit ID).
 *   3. Set `ADS_IN_TEST_MODE` to `false`.
 */

/** Master switch for test ads. Keep `true` until your own ad units are live. */
export const ADS_IN_TEST_MODE = true;

/** Google sample AdMob application ID (must also live in AndroidManifest via strings.xml). */
export const ADMOB_APP_ID = "ca-app-pub-3940256099942544~3347511713";

export const AD_UNITS = {
  /** Persistent top banner. */
  banner: "ca-app-pub-3940256099942544/6300978111",
  /** Full-screen ad shown between missions. */
  interstitial: "ca-app-pub-3940256099942544/1033173712",
  /** Optional full-screen ad that grants a squad resupply. */
  rewarded: "ca-app-pub-3940256099942544/5224354917",
} as const;
