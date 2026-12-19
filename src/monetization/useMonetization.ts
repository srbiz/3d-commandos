import { useSyncExternalStore } from "react";
import { getMonetizationSnapshot, subscribeMonetization } from "./iap";

/** Live view of purchases/entitlements for React components. */
export function useMonetization() {
  return useSyncExternalStore(subscribeMonetization, getMonetizationSnapshot);
}
