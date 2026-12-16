/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin that serves illustrations, audio, brand art and UI sound. */
  readonly VITE_ASSET_BASE?: string;
}

declare module "virtual:atlas-startup" {
  export const atlasMeta: { id: string; count: number; cefr: string[] };
  export const atlasIndexPath: string;
  export const atlasIpaPath: string | null;
}
