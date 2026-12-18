// Pure wallpaper URL validation, image-sharing site classification, and
// metadata/oEmbed/API/HTML extraction helpers. Zero DOM or chrome.* dependencies.

const DIRECT_IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|avif|gif|bmp|jfif)(?:$|\?)/i;

const DIRECT_IMAGE_HOSTS = new Map([
  ["images.unsplash.com", "Unsplash"],
  ["images.pexels.com", "Pexels"],
  ["i.imgur.com", "Imgur"],
  ["w.wallhaven.cc", "Wallhaven"],
  ["cdn.pixabay.com", "Pixabay"],
  ["upload.wikimedia.org", "Wikimedia Commons"],
  ["i.redd.it", "Reddit"],
  ["preview.redd.it", "Reddit"],
  ["i.pinimg.com", "Pinterest"],
  ["live.staticflickr.com", "Flickr"],
]);

export function decodeHtmlEntities(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

export function isSafeHttpUrl(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateWallpaperInputUrl(raw) {
  if (typeof raw !== "string") {
    throw new Error("Paste an image URL or image page link.");
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Paste an image URL or image page link.");
  }
  if (trimmed.length > 4096) {
    throw new Error("That URL is too long.");
  }

  // Reject explicit non-http(s) schemes right away before attempting normalization.
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  let candidate = trimmed;
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      throw new Error("Only http:// and https:// links are supported.");
    }
  } else {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:\/|\?|$)/i.test(trimmed)) {
      throw new Error("Enter a valid http:// or https:// web address.");
    }
    candidate = `https://${trimmed}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Enter a valid http:// or https:// web address.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// links are supported.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Remove credentials from the link.");
  }
  if (!parsed.hostname || !parsed.hostname.includes(".") && parsed.hostname !== "localhost") {
    throw new Error("Enter a complete web address.");
  }
  return parsed.href;
}

export function upgradeImageResolution(url) {
  if (!isSafeHttpUrl(url)) return url;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === "images.unsplash.com") {
      const currentW = Number(parsed.searchParams.get("w") || 0);
      if (!currentW || currentW < 2400) parsed.searchParams.set("w", "2400");
      parsed.searchParams.set("auto", "format");
      parsed.searchParams.set("fit", "max");
      parsed.searchParams.set("q", "85");
      parsed.searchParams.delete("h");
      parsed.searchParams.delete("crop");
      return parsed.href;
    }
    if (host === "images.pexels.com") {
      const currentW = Number(parsed.searchParams.get("w") || 0);
      if (!currentW || currentW < 2400) parsed.searchParams.set("w", "2400");
      parsed.searchParams.set("auto", "compress");
      parsed.searchParams.set("cs", "tinysrgb");
      parsed.searchParams.delete("h");
      return parsed.href;
    }
    if (host === "cdn.pixabay.com") {
      parsed.pathname = parsed.pathname.replace(/_(?:640|960_720)(\.[a-z]+)$/i, "_1280$1");
      return parsed.href;
    }
    return parsed.href;
  } catch {
    return url;
  }
}

function titleFromSlug(slug) {
  if (!slug) return "";
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim()
    .slice(0, 140);
}

/**
 * Classifies a validated http(s) URL into a resolution plan.
 */
export function classifyWallpaperUrl(validUrl) {
  const parsed = new URL(validUrl);
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const fullHost = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // 1. Direct known image CDNs
  if (DIRECT_IMAGE_HOSTS.has(fullHost)) {
    return {
      kind: "direct",
      site: DIRECT_IMAGE_HOSTS.get(fullHost),
      candidateUrls: [upgradeImageResolution(validUrl)],
      pageUrl: validUrl,
      origins: [],
    };
  }

  // 2. Unsplash page URLs: unsplash.com/photos/<slug-or-id> (and localized /es/fotos/...)
  if (host === "unsplash.com") {
    const photoMatch = pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:photos|fotos)\/([^/?#]+)/i);
    if (photoMatch) {
      const slug = photoMatch[1];
      return {
        kind: "fetch",
        site: "Unsplash",
        pageUrl: validUrl,
        oembedUrl: `https://unsplash.com/oembed?url=${encodeURIComponent(validUrl)}`,
        titleHint: titleFromSlug(slug.replace(/-[A-Za-z0-9_-]{8,14}$/, "")),
        origins: [`${parsed.origin}/*`],
      };
    }
  }

  // 3. Pexels page URLs: pexels.com/photo/<slug>-<numeric-id>/
  if (host === "pexels.com") {
    const pexelsMatch = pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?photo\/(?:([^/]+?)-)?(\d+)\/?$/i);
    if (pexelsMatch) {
      const [, slug, id] = pexelsMatch;
      return {
        kind: "direct-or-fetch",
        site: "Pexels",
        candidateUrls: [
          `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=2400`,
        ],
        pageUrl: validUrl,
        titleHint: titleFromSlug(slug || ""),
        origins: [`${parsed.origin}/*`],
      };
    }
  }

  // 4. Pixabay page URLs: pixabay.com/photos/... or /illustrations/... or /vectors/...
  if (host === "pixabay.com") {
    if (/^\/(?:[a-z]{2}\/)?(?:photos|illustrations|vectors)\//i.test(pathname)) {
      return {
        kind: "fetch",
        site: "Pixabay",
        pageUrl: validUrl,
        origins: [`${parsed.origin}/*`],
      };
    }
  }

  // 5. Imgur single image vs gallery/album
  if (host === "imgur.com" || host === "m.imgur.com") {
    const singleMatch = pathname.match(/^\/([A-Za-z0-9]{5,12})\/?$/);
    if (singleMatch && !["gallery", "about", "upload", "signin", "register", "search"].includes(singleMatch[1].toLowerCase())) {
      const id = singleMatch[1];
      return {
        kind: "direct-or-fetch",
        site: "Imgur",
        candidateUrls: [
          `https://i.imgur.com/${id}.jpg`,
          `https://i.imgur.com/${id}.png`,
          `https://i.imgur.com/${id}.webp`,
        ],
        pageUrl: validUrl,
        origins: [`${parsed.origin}/*`],
      };
    }
    if (/^\/(?:gallery|a)\//i.test(pathname)) {
      return {
        kind: "fetch",
        site: "Imgur",
        pageUrl: validUrl,
        origins: [`${parsed.origin}/*`],
      };
    }
  }

  // 6. Wikimedia Commons: commons.wikimedia.org/wiki/File:...
  if (host === "commons.wikimedia.org") {
    const fileMatch = pathname.match(/^\/wiki\/(File:.+)$/i);
    if (fileMatch) {
      const fileTitle = decodeURIComponent(fileMatch[1]);
      return {
        kind: "wikimedia",
        site: "Wikimedia Commons",
        fileTitle,
        apiUrl: `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileTitle)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=2560&format=json&origin=*`,
        pageUrl: validUrl,
        origins: [],
      };
    }
  }

  // 7. Wallhaven: wallhaven.cc/w/<id>
  if (host === "wallhaven.cc") {
    const whMatch = pathname.match(/^\/w\/([a-z0-9]{6})\/?$/i);
    if (whMatch) {
      const id = whMatch[1].toLowerCase();
      const prefix = id.slice(0, 2);
      return {
        kind: "wallhaven",
        site: "Wallhaven",
        id,
        apiUrl: `https://wallhaven.cc/api/v1/w/${id}`,
        candidateUrls: [
          `https://w.wallhaven.cc/full/${prefix}/wallhaven-${id}.jpg`,
          `https://w.wallhaven.cc/full/${prefix}/wallhaven-${id}.png`,
        ],
        pageUrl: validUrl,
        origins: ["https://wallhaven.cc/*"],
      };
    }
  }

  // 8. Flickr: flickr.com/photos/... or flic.kr/p/...
  if (host === "flickr.com" || host === "flic.kr") {
    return {
      kind: "oembed-or-fetch",
      site: "Flickr",
      oembedUrl: `https://www.flickr.com/services/oembed/?format=json&url=${encodeURIComponent(validUrl)}`,
      pageUrl: validUrl,
      origins: ["https://www.flickr.com/*", `${parsed.origin}/*`],
    };
  }

  // 9. DeviantArt
  if (host === "deviantart.com" || host.endsWith(".deviantart.com") || host === "fav.me") {
    return {
      kind: "oembed-or-fetch",
      site: "DeviantArt",
      oembedUrl: `https://backend.deviantart.com/oembed?url=${encodeURIComponent(validUrl)}`,
      pageUrl: validUrl,
      origins: ["https://backend.deviantart.com/*", `${parsed.origin}/*`],
    };
  }

  // 10. Reddit posts
  if (host === "reddit.com" || host === "old.reddit.com" || host === "np.reddit.com") {
    if (/^\/r\/[^/]+\/comments\//i.test(pathname)) {
      const cleanPath = pathname.replace(/\/+$/, "");
      return {
        kind: "reddit",
        site: "Reddit",
        jsonUrl: `https://www.reddit.com${cleanPath}.json?raw_json=1`,
        pageUrl: validUrl,
        origins: ["https://www.reddit.com/*", `${parsed.origin}/*`],
      };
    }
  }

  // 11. Pinterest
  if (host === "pinterest.com" || host.endsWith(".pinterest.com") || host === "pin.it") {
    return {
      kind: "fetch",
      site: "Pinterest",
      pageUrl: validUrl,
      origins: [`${parsed.origin}/*`],
    };
  }

  // 12. Direct image extension anywhere
  if (DIRECT_IMAGE_EXT_RE.test(pathname)) {
    return {
      kind: "direct",
      site: host,
      candidateUrls: [validUrl],
      pageUrl: validUrl,
      origins: [],
    };
  }

  // 13. Generic URL: could be an extensionless direct image (e.g. picsum.photos/2560/1440)
  // OR an HTML page with og:image / twitter:image / JSON-LD metadata.
  return {
    kind: "probe-or-fetch",
    site: host,
    candidateUrls: [validUrl],
    pageUrl: validUrl,
    origins: [`${parsed.origin}/*`],
  };
}

function resolveMaybeRelative(candidate, baseUrl) {
  if (typeof candidate !== "string") return "";
  const cleaned = decodeHtmlEntities(candidate).trim();
  if (!cleaned) return "";
  try {
    const resolved = new URL(cleaned, baseUrl).href;
    return isSafeHttpUrl(resolved) ? resolved : "";
  } catch {
    return "";
  }
}

function stripHtmlTags(value) {
  if (typeof value !== "string") return "";
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function parseWikimediaResponse(json, pageUrl) {
  const pages = json?.query?.pages;
  if (!pages || typeof pages !== "object") return null;
  const page = Object.values(pages)[0];
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const imageUrl = resolveMaybeRelative(info.thumburl || info.url, pageUrl);
  if (!imageUrl) return null;
  const meta = info.extmetadata || {};
  const title = stripHtmlTags(meta.ObjectName?.value || page.title?.replace(/^File:/i, "").replace(/\.[^.]+$/, "") || "").slice(0, 140);
  const author = stripHtmlTags(meta.Artist?.value || "").slice(0, 120);
  return {
    imageUrl,
    sourceUrl: pageUrl,
    title: title || undefined,
    author: author || undefined,
    site: "Wikimedia Commons",
  };
}

export function parseWallhavenResponse(json, pageUrl) {
  const path = json?.data?.path;
  const imageUrl = resolveMaybeRelative(path, pageUrl);
  if (!imageUrl) return null;
  const author = typeof json?.data?.uploader?.username === "string" ? json.data.uploader.username.slice(0, 120) : undefined;
  const resolution = typeof json?.data?.resolution === "string" ? json.data.resolution : "";
  const title = resolution ? `Wallhaven (${resolution})` : `Wallhaven ${json?.data?.id || ""}`.trim();
  return {
    imageUrl,
    sourceUrl: pageUrl,
    title,
    author,
    site: "Wallhaven",
  };
}

export function parseOEmbedResponse(json, pageUrl, site) {
  if (!json || typeof json !== "object") return null;
  const rawImage =
    (json.type === "photo" && typeof json.url === "string" ? json.url : "") ||
    (typeof json.fullsize_url === "string" ? json.fullsize_url : "") ||
    (typeof json.url === "string" ? json.url : "") ||
    (typeof json.thumbnail_url === "string" ? json.thumbnail_url : "");
  const imageUrl = upgradeImageResolution(resolveMaybeRelative(rawImage, pageUrl));
  if (!imageUrl) return null;
  const title = typeof json.title === "string" ? decodeHtmlEntities(json.title).trim().slice(0, 140) : undefined;
  const author = typeof json.author_name === "string" ? decodeHtmlEntities(json.author_name).trim().slice(0, 120) : undefined;
  return {
    imageUrl,
    sourceUrl: pageUrl,
    title: title || undefined,
    author: author || undefined,
    site: site || json.provider_name || undefined,
  };
}

export function parseRedditResponse(json, pageUrl) {
  const listing = Array.isArray(json) ? json[0] : json;
  const post = listing?.data?.children?.[0]?.data;
  if (!post) return null;

  let rawImage = "";
  const dest = typeof post.url_overridden_by_dest === "string" ? post.url_overridden_by_dest : typeof post.url === "string" ? post.url : "";
  if (DIRECT_IMAGE_EXT_RE.test(dest) || /^https?:\/\/i\.redd\.it\//i.test(dest)) {
    rawImage = dest;
  } else if (post.preview?.images?.[0]?.source?.url) {
    rawImage = decodeHtmlEntities(post.preview.images[0].source.url);
  } else if (post.media_metadata && typeof post.media_metadata === "object") {
    const first = Object.values(post.media_metadata).find((entry) => entry?.s?.u || entry?.s?.gif);
    if (first?.s?.u) rawImage = decodeHtmlEntities(first.s.u);
  }
  const imageUrl = resolveMaybeRelative(rawImage, pageUrl);
  if (!imageUrl) return null;
  return {
    imageUrl,
    sourceUrl: pageUrl,
    title: typeof post.title === "string" ? decodeHtmlEntities(post.title).trim().slice(0, 140) : undefined,
    author: typeof post.author === "string" ? `u/${post.author}`.slice(0, 120) : undefined,
    site: "Reddit",
  };
}

function extractMetaTags(html) {
  const map = new Map();
  const metaRe = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRe.exec(html)) !== null) {
    const tag = match[0];
    const keyMatch = tag.match(/\b(?:property|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const key = (keyMatch?.[1] || keyMatch?.[2] || keyMatch?.[3] || "").toLowerCase();
    const content = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3] ?? "";
    if (key && content && !map.has(key)) {
      map.set(key, decodeHtmlEntities(content).trim());
    }
  }
  return map;
}

function extractLinkImageSrc(html) {
  const linkRe = /<link\b[^>]*>/gi;
  let match;
  while ((match = linkRe.exec(html)) !== null) {
    const tag = match[0];
    if (!/\brel\s*=\s*(?:"[^"]*\bimage_src\b[^"]*"|'[^']*\bimage_src\b[^']*'|image_src\b)/i.test(tag)) continue;
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const href = hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || "";
    if (href) return decodeHtmlEntities(href).trim();
  }
  return "";
}

function extractFromJsonLd(html) {
  const scriptRe = /<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json')[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  const result = { imageUrl: "", title: "", author: "" };
  const inspect = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) inspect(item);
      return;
    }
    if (!result.imageUrl) {
      if (typeof node.contentUrl === "string") result.imageUrl = node.contentUrl;
      else if (typeof node.image === "string") result.imageUrl = node.image;
      else if (Array.isArray(node.image) && typeof node.image[0] === "string") result.imageUrl = node.image[0];
      else if (node.image && typeof node.image === "object") {
        result.imageUrl = node.image.contentUrl || node.image.url || "";
      }
    }
    if (!result.title && typeof node.name === "string") result.title = node.name;
    if (!result.author) {
      const a = node.author || node.creator;
      if (typeof a === "string") result.author = a;
      else if (a && typeof a === "object" && typeof a.name === "string") result.author = a.name;
    }
    if (node["@graph"]) inspect(node["@graph"]);
  };

  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      inspect(parsed);
      if (result.imageUrl) break;
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }
  return result;
}

function extractTitleTag(html) {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? stripHtmlTags(match[1]).slice(0, 140) : "";
}

/**
 * Extracts the best wallpaper image URL + optional title and author from page HTML.
 */
export function extractImageFromHtml(html, pageUrl, site = "") {
  if (typeof html !== "string" || !html) return null;

  const meta = extractMetaTags(html);
  const jsonLd = extractFromJsonLd(html);
  const linkImage = extractLinkImageSrc(html);

  const candidates = [
    jsonLd.imageUrl,
    meta.get("og:image:secure_url"),
    meta.get("og:image"),
    meta.get("twitter:image:src"),
    meta.get("twitter:image"),
    linkImage,
  ];

  // Site-specific high-res fallback if meta tags were missing
  if (site === "Unsplash") {
    const unsplashMatch = html.match(/https:\/\/images\.unsplash\.com\/photo-[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/i);
    if (unsplashMatch) candidates.unshift(decodeHtmlEntities(unsplashMatch[0]).replace(/\\u0026/g, "&"));
  } else if (site === "Pixabay") {
    const pixabayMatch = html.match(/https:\/\/cdn\.pixabay\.com\/photo\/[A-Za-z0-9/._-]+\.(?:jpg|jpeg|png|webp)/i);
    if (pixabayMatch) candidates.unshift(pixabayMatch[0]);
  } else if (site === "Imgur") {
    const imgurMatch = html.match(/https:\/\/i\.imgur\.com\/[A-Za-z0-9]+\.(?:jpg|jpeg|png|webp)/i);
    if (imgurMatch) candidates.push(imgurMatch[0]);
  } else if (site === "Wallhaven") {
    const whMatch = html.match(/https:\/\/w\.wallhaven\.cc\/full\/[a-z0-9]{2}\/wallhaven-[a-z0-9]+\.(?:jpg|png)/i);
    if (whMatch) candidates.unshift(whMatch[0]);
  }

  let imageUrl = "";
  for (const candidate of candidates) {
    const resolved = resolveMaybeRelative(candidate, pageUrl);
    if (resolved) {
      imageUrl = upgradeImageResolution(resolved);
      break;
    }
  }
  if (!imageUrl) return null;

  const title = (
    jsonLd.title ||
    meta.get("og:title") ||
    meta.get("twitter:title") ||
    extractTitleTag(html) ||
    ""
  )
    .replace(/\s*[|–—-]\s*(?:Unsplash|Pexels|Pixabay|Imgur|Flickr|Pinterest|DeviantArt|Wallhaven)\s*$/i, "")
    .trim()
    .slice(0, 140);

  const author = (
    jsonLd.author ||
    meta.get("author") ||
    meta.get("twitter:creator") ||
    ""
  )
    .trim()
    .slice(0, 120);

  return {
    imageUrl,
    sourceUrl: pageUrl,
    title: title || undefined,
    author: author || undefined,
    site: site || new URL(pageUrl).hostname.replace(/^www\./, ""),
  };
}

export function normalizeUrlWallpaper(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!isSafeHttpUrl(raw.imageUrl)) return null;
  const sourceUrl = isSafeHttpUrl(raw.sourceUrl) ? raw.sourceUrl : undefined;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 80) : `wp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    imageUrl: raw.imageUrl.trim(),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(typeof raw.title === "string" && raw.title.trim() ? { title: raw.title.trim().slice(0, 140) } : {}),
    ...(typeof raw.author === "string" && raw.author.trim() ? { author: raw.author.trim().slice(0, 120) } : {}),
    ...(typeof raw.site === "string" && raw.site.trim() ? { site: raw.site.trim().slice(0, 60) } : {}),
    addedAt: typeof raw.addedAt === "number" && Number.isFinite(raw.addedAt) ? raw.addedAt : Date.now(),
  };
}

export function normalizeUrlWallpapers(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = normalizeUrlWallpaper(item);
    if (!clean) continue;
    if (seen.has(clean.imageUrl)) continue;
    seen.add(clean.imageUrl);
    out.push(clean);
    if (out.length >= 24) break;
  }
  return out;
}
