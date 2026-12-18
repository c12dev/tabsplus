import {
  classifyWallpaperUrl,
  extractImageFromHtml,
  isSafeHttpUrl,
  parseOEmbedResponse,
  parseRedditResponse,
  parseWallhavenResponse,
  parseWikimediaResponse,
  upgradeImageResolution,
  validateWallpaperInputUrl,
  type ResolvedWallpaper,
} from "./wallpaper-url.js";

const FETCH_TIMEOUT_MS = 12_000;
const MAX_HTML_BYTES = 512 * 1024;

async function safeFetch(url: string, accept = "*/*"): Promise<Response> {
  if (!isSafeHttpUrl(url)) {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { Accept: accept },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.url && !isSafeHttpUrl(response.url)) {
    throw new Error("Blocked redirect to an unsupported URL.");
  }
  return response;
}

async function readCappedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return (await response.text()).slice(0, MAX_HTML_BYTES);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(Math.min(total, MAX_HTML_BYTES));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.byteLength, merged.byteLength - offset);
    if (take <= 0) break;
    merged.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return new TextDecoder().decode(merged);
}

async function resolveFromPageFetch(pageUrl: string, site: string): Promise<ResolvedWallpaper | null> {
  const response = await safeFetch(pageUrl, "text/html,application/xhtml+xml,image/*,*/*;q=0.8");
  if (!response.ok) {
    throw new Error(`Could not load that page (HTTP ${response.status}).`);
  }
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const finalUrl = response.url && isSafeHttpUrl(response.url) ? response.url : pageUrl;

  // Direct image URLs without a file extension (e.g. picsum.photos or CDN endpoints)
  if (contentType.startsWith("image/")) {
    await response.body?.cancel().catch(() => {});
    return {
      imageUrl: upgradeImageResolution(finalUrl),
      site: site || new URL(finalUrl).hostname.replace(/^www\./, ""),
    };
  }

  const html = await readCappedText(response);
  return extractImageFromHtml(html, finalUrl, site);
}

/**
 * Resolves a wallpaper URL (image-sharing site page or direct image URL) from the
 * MV3 background service worker.
 */
export async function resolveWallpaperUrlInBackground(rawUrl: unknown): Promise<ResolvedWallpaper> {
  const validUrl = validateWallpaperInputUrl(rawUrl);
  const plan = classifyWallpaperUrl(validUrl);

  // 1. Wikimedia Commons CORS-friendly MediaWiki API
  if (plan.kind === "wikimedia" && plan.apiUrl) {
    const response = await safeFetch(plan.apiUrl, "application/json");
    if (response.ok) {
      const parsed = parseWikimediaResponse(await response.json(), plan.pageUrl);
      if (parsed) return parsed;
    }
  }

  // 2. Wallhaven JSON API
  if (plan.kind === "wallhaven" && plan.apiUrl) {
    try {
      const response = await safeFetch(plan.apiUrl, "application/json");
      if (response.ok) {
        const parsed = parseWallhavenResponse(await response.json(), plan.pageUrl);
        if (parsed) return parsed;
      }
    } catch {
      // Fall through to HTML extraction or direct CDN candidate.
    }
  }

  // 3. Reddit JSON API
  if (plan.kind === "reddit" && plan.jsonUrl) {
    try {
      const response = await safeFetch(plan.jsonUrl, "application/json");
      if (response.ok) {
        const parsed = parseRedditResponse(await response.json(), plan.pageUrl);
        if (parsed) return parsed;
      }
    } catch {
      // Fall through to HTML extraction.
    }
  }

  // 4. oEmbed endpoints (Unsplash, Flickr, DeviantArt)
  if (plan.oembedUrl) {
    try {
      const response = await safeFetch(plan.oembedUrl, "application/json");
      if (response.ok) {
        const parsed = parseOEmbedResponse(await response.json(), plan.pageUrl, plan.site);
        if (parsed) {
          return {
            ...parsed,
            title: parsed.title || plan.titleHint,
          };
        }
      }
    } catch {
      // Fall through to HTML extraction.
    }
  }

  // 5. Generic / page HTML fetch (also verifies direct extensionless image Content-Type)
  const fromPage = await resolveFromPageFetch(plan.pageUrl, plan.site);
  if (fromPage) {
    return {
      ...fromPage,
      title: fromPage.title || plan.titleHint,
    };
  }

  throw new Error(
    "Could not find a wallpaper image on that page. Try copying the direct image address instead.",
  );
}
