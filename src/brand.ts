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
  /** Name of the game whose cards and designs the app shows (credited in Acerca de); absent in the example brand. */
  readonly gameName?: string;
}

declare const __BRAND__: Brand;

export const BRAND: Brand = __BRAND__;
