export type UrlWallpaper = {
  id: string;
  imageUrl: string;
  sourceUrl?: string;
  title?: string;
  author?: string;
  site?: string;
  addedAt: number;
};

export type ResolvedWallpaper = {
  imageUrl: string;
  sourceUrl?: string;
  title?: string;
  author?: string;
  site?: string;
};

export type WallpaperPlan = {
  kind: "direct" | "direct-or-fetch" | "fetch" | "wikimedia" | "wallhaven" | "oembed-or-fetch" | "reddit" | "probe-or-fetch";
  site: string;
  pageUrl: string;
  candidateUrls?: string[];
  oembedUrl?: string;
  apiUrl?: string;
  jsonUrl?: string;
  fileTitle?: string;
  id?: string;
  titleHint?: string;
  origins: string[];
};

export function decodeHtmlEntities(value: string): string;
export function isSafeHttpUrl(value: unknown): value is string;
export function validateWallpaperInputUrl(raw: unknown): string;
export function upgradeImageResolution(url: string): string;
export function classifyWallpaperUrl(validUrl: string): WallpaperPlan;
export function parseWikimediaResponse(json: any, pageUrl: string): ResolvedWallpaper | null;
export function parseWallhavenResponse(json: any, pageUrl: string): ResolvedWallpaper | null;
export function parseOEmbedResponse(json: any, pageUrl: string, site?: string): ResolvedWallpaper | null;
export function parseRedditResponse(json: any, pageUrl: string): ResolvedWallpaper | null;
export function extractImageFromHtml(html: string, pageUrl: string, site?: string): ResolvedWallpaper | null;
export function normalizeUrlWallpaper(raw: unknown): UrlWallpaper | null;
export function normalizeUrlWallpapers(list: unknown): UrlWallpaper[];
