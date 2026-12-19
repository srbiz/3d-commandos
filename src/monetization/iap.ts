import { Capacitor } from "@capacitor/core";
import {
  ErrorCode,
  Platform,
  ProductType,
  store,
  type IError,
  type Product,
  type Transaction,
} from "capacitor-plugin-cdv-purchase";
import { PRODUCTS, type ProductId } from "./products";

/**
 * In-app purchases backed by Google Play Billing through
 * `capacitor-plugin-cdv-purchase`. On the browser this module stays inert
 * (`status === "unsupported"`) so the web build keeps working.
 */

export type StoreStatus = "idle" | "unsupported" | "initializing" | "ready" | "error";

export interface Entitlements {
  /** Permanent "Remove Ads" purchase. Drives banner + interstitial behaviour. */
  removeAds: boolean;
  /** Supporter pack purchase. */
  supporter: boolean;
}

export interface MonetizationSnapshot {
  native: boolean;
  status: StoreStatus;
  entitlements: Entitlements;
  /** productId -> owned (non-consumables only). */
  owned: Record<string, boolean>;
  /** productId -> price formatted by Google Play (falls back to catalogue label). */
  prices: Record<string, string>;
  /** productId of an in-flight purchase/restore, or null. */
  busy: string | null;
  error: string | null;
  /** Unconsumed "Field Supplies" purchases waiting to be applied in-game. */
  pendingSupplyDrop: number;
}

const ENTITLEMENTS_KEY = "commandos.entitlements.v1";
const SUPPLY_KEY = "commandos.pendingSupplyDrop.v1";
const SUPPLY_PRODUCT_ID = "field_supplies";

function loadEntitlements(): Entitlements {
  try {
    const raw = localStorage.getItem(ENTITLEMENTS_KEY);
    if (raw) return { removeAds: false, supporter: false, ...JSON.parse(raw) };
  } catch {
    /* corrupted cache — fall through to defaults */
  }
  return { removeAds: false, supporter: false };
}

function loadPendingSupply(): number {
  const value = Number(localStorage.getItem(SUPPLY_KEY) ?? "0");
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

const isNative = Capacitor.isNativePlatform();

const state: MonetizationSnapshot = {
  native: isNative,
  status: isNative ? "idle" : "unsupported",
  entitlements: loadEntitlements(),
  owned: {},
  prices: {},
  busy: null,
  error: null,
  pendingSupplyDrop: loadPendingSupply(),
};

const listeners = new Set<() => void>();
let cachedSnapshot: MonetizationSnapshot | null = null;

function emit() {
  cachedSnapshot = null;
  for (const listener of listeners) listener();
}

export function getMonetizationSnapshot(): MonetizationSnapshot {
  if (!cachedSnapshot) {
    cachedSnapshot = {
      ...state,
      entitlements: { ...state.entitlements },
      owned: { ...state.owned },
      prices: { ...state.prices },
    };
  }
  return cachedSnapshot;
}

export function subscribeMonetization(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Synchronous read for modules (ads) that must react to purchases instantly. */
export function getEntitlements(): Entitlements {
  return state.entitlements;
}

function persistEntitlements() {
  try {
    localStorage.setItem(ENTITLEMENTS_KEY, JSON.stringify(state.entitlements));
  } catch {
    /* storage unavailable — entitlements simply stay in memory */
  }
}

function persistPendingSupply() {
  try {
    localStorage.setItem(SUPPLY_KEY, String(state.pendingSupplyDrop));
  } catch {
    /* ignore */
  }
}

function applyEntitlement(productId: string) {
  if (productId === "commandos_remove_ads") state.entitlements.removeAds = true;
  if (productId === "commandos_supporter") state.entitlements.supporter = true;
  persistEntitlements();
}

function knownOwned(productId: string): boolean {
  if (productId === "commandos_remove_ads") return state.entitlements.removeAds;
  if (productId === "commandos_supporter") return state.entitlements.supporter;
  return false;
}

function syncOwned() {
  for (const def of PRODUCTS) {
    const product = store.get(def.id);
    if (!product) continue;
    if (product.owned) applyEntitlement(def.id);
    state.owned[def.id] = product.owned || knownOwned(def.id);
    const price = product.getOffer()?.pricingPhases?.[0]?.price;
    if (price) state.prices[def.id] = price;
  }
}

function onProductUpdated(product: Product) {
  if (product.owned) applyEntitlement(product.id);
  state.owned[product.id] = product.owned || knownOwned(product.id);
  const price = product.getOffer()?.pricingPhases?.[0]?.price;
  if (price) state.prices[product.id] = price;
  emit();
}

async function onApproved(transaction: Transaction) {
  try {
    if (transaction.isAcknowledged) {
      // Already fulfilled on an earlier run — just finish the transaction.
      await transaction.finish();
      return;
    }
    const productId = transaction.products[0]?.id;
    if (productId === SUPPLY_PRODUCT_ID) {
      state.pendingSupplyDrop += 1;
      persistPendingSupply();
    } else if (productId) {
      applyEntitlement(productId);
    }
    await transaction.finish();
  } catch (error) {
    console.warn("[iap] failed to finish transaction", error);
  } finally {
    syncOwned();
    emit();
  }
}

let initializing = false;

/** Register the catalogue and connect to Google Play Billing (native only). */
export async function initIap(): Promise<void> {
  if (!isNative || initializing) return;
  initializing = true;
  state.status = "initializing";
  emit();
  try {
    store.register(
      PRODUCTS.map((def) => ({
        id: def.id,
        platform: Platform.GOOGLE_PLAY,
        type: def.kind === "consumable" ? ProductType.CONSUMABLE : ProductType.NON_CONSUMABLE,
      })),
    );

    store
      .when()
      .productUpdated((product) => onProductUpdated(product))
      .approved((transaction) => void onApproved(transaction));

    const errors = await store.initialize();
    syncOwned();
    if (errors.length) {
      state.status = "error";
      state.error = errors.map((error) => error.message).join(" / ");
    } else {
      state.status = "ready";
      state.error = null;
    }
  } catch (error) {
    state.status = "error";
    state.error = error instanceof Error ? error.message : String(error);
  } finally {
    initializing = false;
    emit();
  }
}

function asIapError(error: unknown): IError | null {
  if (typeof error === "object" && error !== null && "isError" in error) return error as IError;
  return null;
}

function isCancellation(error: IError): boolean {
  return error.code === ErrorCode.PAYMENT_CANCELLED;
}

interface OrderRequest extends Promise<IError | undefined> {
  cancelled?: (cb: () => void) => unknown;
  failed?: (cb: (error: IError) => void) => unknown;
}

/** Launch the Google Play purchase flow for one catalogue product. */
export async function purchase(productId: ProductId): Promise<void> {
  if (!isNative || state.status !== "ready" || state.busy) return;
  state.busy = productId;
  state.error = null;
  emit();
  try {
    const offer = store.get(productId)?.getOffer();
    if (!offer) {
      state.error = "This item is not available from Google Play yet.";
      return;
    }
    const request = store.order(offer) as OrderRequest;
    // Guard against flows where the promise itself never settles (user backed out).
    request.cancelled?.(() => {
      state.busy = null;
      emit();
    });
    request.failed?.((error) => {
      if (!isCancellation(error)) state.error = error.message;
      state.busy = null;
      emit();
    });
    const result = await request;
    if (result && !isCancellation(result)) state.error = result.message;
  } catch (error) {
    const iapError = asIapError(error);
    if (iapError) {
      if (!isCancellation(iapError)) state.error = iapError.message;
    } else {
      const message = error instanceof Error ? error.message : String(error);
      if (!/cancel/i.test(message)) state.error = message;
    }
  } finally {
    state.busy = null;
    emit();
  }
}

/** Re-sync owned products from Google Play (also covers reinstall recovery). */
export async function restorePurchases(): Promise<void> {
  if (!isNative || state.status !== "ready" || state.busy) return;
  state.busy = "__restore__";
  state.error = null;
  emit();
  try {
    const result = await store.restorePurchases();
    if (result && !isCancellation(result)) state.error = result.message;
    syncOwned();
  } catch (error) {
    const iapError = asIapError(error);
    if (iapError && !isCancellation(iapError)) state.error = iapError.message;
  } finally {
    state.busy = null;
    emit();
  }
}

/** Consume one pending "Field Supplies" drop (called when it is applied in-game). */
export function consumePendingSupplyDrop() {
  if (state.pendingSupplyDrop <= 0) return;
  state.pendingSupplyDrop -= 1;
  persistPendingSupply();
  emit();
}
