import { Capacitor } from "@capacitor/core";
import {
  AdMob,
  AdmobConsentStatus,
  BannerAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
  InterstitialAdPluginEvents,
  RewardAdPluginEvents,
} from "@capacitor-community/admob";
import { AD_UNITS, ADS_IN_TEST_MODE } from "./adUnits";
import { getEntitlements } from "./iap";

/**
 * AdMob wrapper for the game: a persistent top banner, a between-missions
 * interstitial and an optional rewarded ad that grants a squad resupply.
 *
 * Every call is a no-op in the browser so `npm run dev` keeps working.
 */

const DEFAULT_BANNER_SHIFT = 64;

let starting = false;
let adsReady = false;
let bannerActive = false;
let bannerShiftSet = false;
let interstitialLoaded = false;
let rewardedLoaded = false;

function native(): boolean {
  return Capacitor.isNativePlatform();
}

function applyBannerShift(height: number) {
  if (!bannerActive || height <= 0) return;
  bannerShiftSet = true;
  document.documentElement.style.setProperty("--ad-banner-height", `${Math.ceil(height)}px`);
  document.documentElement.classList.add("ad-banner-active");
}

function clearBannerShift() {
  document.documentElement.classList.remove("ad-banner-active");
  document.documentElement.style.removeProperty("--ad-banner-height");
  bannerShiftSet = false;
}

async function prepareInterstitial(): Promise<void> {
  if (!adsReady || getEntitlements().removeAds) return;
  try {
    await AdMob.prepareInterstitial({
      adId: AD_UNITS.interstitial,
      isTesting: ADS_IN_TEST_MODE,
      immersiveMode: true,
    });
    interstitialLoaded = true;
  } catch {
    interstitialLoaded = false;
  }
}

async function prepareRewarded(): Promise<void> {
  if (!adsReady) return;
  try {
    await AdMob.prepareRewardVideoAd({
      adId: AD_UNITS.rewarded,
      isTesting: ADS_IN_TEST_MODE,
      immersiveMode: true,
    });
    rewardedLoaded = true;
  } catch {
    rewardedLoaded = false;
  }
}

/**
 * One-time startup: UMP consent (EEA), SDK init, top banner, and preloading
 * of the interstitial + rewarded pools.
 */
export async function initAds(): Promise<void> {
  if (!native() || starting) return;
  starting = true;
  try {
    // EU user consent flow — no-op where consent is not required.
    try {
      const info = await AdMob.requestConsentInfo();
      if (info.status === AdmobConsentStatus.REQUIRED && info.isConsentFormAvailable) {
        await AdMob.showConsentForm();
      }
    } catch (error) {
      console.warn("[ads] consent flow skipped", error);
    }

    await AdMob.initialize();
    adsReady = true;

    await AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
      interstitialLoaded = true;
    });
    await AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, () => {
      interstitialLoaded = false;
    });
    await AdMob.addListener(RewardAdPluginEvents.Loaded, () => {
      rewardedLoaded = true;
    });
    await AdMob.addListener(RewardAdPluginEvents.FailedToLoad, () => {
      rewardedLoaded = false;
    });

    await showTopBanner();
    void prepareInterstitial();
    void prepareRewarded();
  } catch (error) {
    console.warn("[ads] initialization failed", error);
    starting = false;
  }
}

/** Show the adaptive banner pinned to the top of the screen (native only). */
export async function showTopBanner(): Promise<void> {
  if (!adsReady || bannerActive || getEntitlements().removeAds) return;
  bannerActive = true;
  try {
    // The banner overlays the WebView: measure it and shift the game shell
    // down so the top bar stays visible underneath.
    await AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => applyBannerShift(size.height));
    await AdMob.addListener(BannerAdPluginEvents.Loaded, () => {
      window.setTimeout(() => {
        if (bannerActive && !bannerShiftSet) applyBannerShift(DEFAULT_BANNER_SHIFT);
      }, 400);
    });
    await AdMob.addListener(BannerAdPluginEvents.FailedToLoad, (info) => {
      console.warn("[ads] banner failed to load", info);
      bannerActive = false;
      clearBannerShift();
    });

    await AdMob.showBanner({
      adId: AD_UNITS.banner,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.TOP_CENTER,
      margin: 0,
      isTesting: ADS_IN_TEST_MODE,
    });
  } catch (error) {
    console.warn("[ads] banner failed", error);
    bannerActive = false;
    clearBannerShift();
  }
}

/** Permanently drop the banner (triggered by the "Remove Ads" purchase). */
export async function removeTopBanner(): Promise<void> {
  if (!bannerActive) return;
  bannerActive = false;
  clearBannerShift();
  if (!native() || !adsReady) return;
  try {
    await AdMob.removeBanner();
  } catch {
    /* already gone */
  }
}

/**
 * Show the interstitial if one is loaded. Returns `true` when an ad was
 * displayed. Preloads the next one immediately. No-op after "Remove Ads".
 */
export async function showInterstitialAd(): Promise<boolean> {
  if (!adsReady || getEntitlements().removeAds || !interstitialLoaded) return false;
  try {
    await AdMob.showInterstitial();
    return true;
  } catch (error) {
    console.warn("[ads] interstitial failed to show", error);
    return false;
  } finally {
    interstitialLoaded = false;
    void prepareInterstitial();
  }
}

export interface RewardedResult {
  earned: boolean;
  type: string;
  amount: number;
}

const REWARD_MISS: RewardedResult = { earned: false, type: "", amount: 0 };

/**
 * Show the rewarded ad. Resolves with the earned reward, or
 * `{ earned: false }` when the user closes it early or no ad is ready.
 */
export async function showRewardedAd(): Promise<RewardedResult> {
  if (!adsReady) return REWARD_MISS;
  try {
    if (!rewardedLoaded) await prepareRewarded();
    if (!rewardedLoaded) return REWARD_MISS;

    let resolveDismissed: (result: RewardedResult) => void = () => {};
    const dismissed = new Promise<RewardedResult>((resolve) => {
      resolveDismissed = resolve;
    });
    const handle = await AdMob.addListener(RewardAdPluginEvents.Dismissed, () => resolveDismissed(REWARD_MISS));
    try {
      // showRewardVideoAd() resolves when the reward is earned; the dismissal
      // promise covers the "closed early" path so callers never hang.
      const result = await Promise.race([AdMob.showRewardVideoAd(), dismissed]);
      if ("earned" in result) return result;
      return { earned: true, type: result.type, amount: result.amount };
    } finally {
      handle.remove();
      rewardedLoaded = false;
      void prepareRewarded();
    }
  } catch (error) {
    console.warn("[ads] rewarded ad failed", error);
    return REWARD_MISS;
  }
}
