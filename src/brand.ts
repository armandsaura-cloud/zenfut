/** Names, ids and hosts of this build. The values come from brand.cjs, injected at build time as __BRAND__. */
export interface Brand {
  readonly productName: string;
  readonly appId: string;
  readonly firestoreProject: string;
  readonly siteUrl: string;
  readonly pagesProject: string;
  readonly storagePrefix: string;
  readonly gameId: string;
  readonly cdnBase: string;
  readonly isExample: boolean;
}

declare const __BRAND__: Brand;

export const BRAND: Brand = __BRAND__;
