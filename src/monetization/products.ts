/**
 * Google Play in-app product catalogue.
 *
 * Every `id` must exist as an in-app product in Play Console for the
 * `com.govindbhumkar.commandos` application, otherwise Google Play reports the
 * product as unavailable at runtime.
 */
export interface StoreProductDef {
  id: string;
  /** Consumables can be bought repeatedly; non-consumables are owned once. */
  kind: "non-consumable" | "consumable";
  title: string;
  blurb: string;
  /** Fallback label shown before Play metadata (prices) arrive. */
  priceLabel: string;
}

export const PRODUCTS: StoreProductDef[] = [
  {
    id: "commandos_remove_ads",
    kind: "non-consumable",
    title: "Remove Ads",
    blurb: "Disables the top banner and all interstitial breaks, permanently.",
    priceLabel: "$2.99",
  },
  {
    id: "commandos_supporter",
    kind: "non-consumable",
    title: "Supporter Pack",
    blurb: "Flags your profile as campaign support and keeps the prototype funded.",
    priceLabel: "$4.99",
  },
  {
    id: "field_supplies",
    kind: "consumable",
    title: "Field Supplies",
    blurb: "Instantly restores the squad to full health and ammunition mid-mission.",
    priceLabel: "$0.99",
  },
];

export type ProductId = (typeof PRODUCTS)[number]["id"];
