import * as React from "react";
import {
  classifyWallpaperUrl,
  validateWallpaperInputUrl,
  type ResolvedWallpaper,
  type UrlWallpaper,
} from "./wallpaper-url.js";

type PreviewCandidate = ResolvedWallpaper & {
  width: number;
  height: number;
};

function probeImage(url: string, timeoutMs = 10_000): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    let settled = false;
    const finish = (value: { width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

async function ensureOriginsPermission(origins: string[]): Promise<boolean> {
  const unique = [...new Set(origins.filter(Boolean))];
  if (!unique.length || !chrome.permissions) return true;
  try {
    const already = await chrome.permissions.contains({ origins: unique });
    if (already) return true;
    return await chrome.permissions.request({ origins: unique });
  } catch {
    return false;
  }
}

export function WallpaperUrlPicker({
  wallpapers,
  activeId,
  isUrlMode,
  onSelect,
  onAdd,
  onRemove,
}: {
  wallpapers: UrlWallpaper[];
  activeId: string | null;
  isUrlMode: boolean;
  onSelect: (id: string) => void;
  onAdd: (wallpaper: UrlWallpaper) => void;
  onRemove: (id: string) => void;
}) {
  const [urlInput, setUrlInput] = React.useState("");
  const [titleInput, setTitleInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [preview, setPreview] = React.useState<PreviewCandidate | null>(null);

  const resolve = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setPreview(null);

    let validUrl: string;
    try {
      validUrl = validateWallpaperInputUrl(urlInput);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enter a valid image URL.");
      return;
    }

    const plan = classifyWallpaperUrl(validUrl);
    setBusy(true);
    try {
      // 1. Direct or deterministic CDN URLs first (no host permission prompt needed!)
      if (plan.candidateUrls?.length) {
        for (const candidate of plan.candidateUrls) {
          const dims = await probeImage(candidate);
          if (dims) {
            const title = plan.titleHint || "";
            setPreview({
              imageUrl: candidate,
              sourceUrl: plan.kind === "direct" ? undefined : plan.pageUrl,
              title: title || undefined,
              site: plan.site,
              width: dims.width,
              height: dims.height,
            });
            setTitleInput(title);
            return;
          }
        }
        if (plan.kind === "direct") {
          throw new Error("Could not load an image from that URL. Check the link and try again.");
        }
      }

      // 2. Request minimal per-origin host permission if this site needs a cross-origin fetch
      if (plan.origins.length > 0) {
        const granted = await ensureOriginsPermission(plan.origins);
        if (!granted) {
          throw new Error(
            `Allow access to ${plan.site} to resolve this page URL, or paste the direct image URL instead.`,
          );
        }
      }

      // 3. Resolve page metadata / oEmbed / API / Content-Type in MV3 background service worker
      const reply = await chrome.runtime.sendMessage({
        type: "wallpaper.resolveUrl",
        url: validUrl,
      });
      if (!reply?.ok) {
        throw new Error(reply?.error || "Could not resolve an image from that URL.");
      }

      const resolved = reply.result as ResolvedWallpaper;
      const dims = await probeImage(resolved.imageUrl);
      if (!dims) {
        throw new Error("Found an image URL on that page, but Chrome could not load it. Try a direct image URL.");
      }

      setPreview({
        ...resolved,
        width: dims.width,
        height: dims.height,
      });
      setTitleInput(resolved.title || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load wallpaper from that URL.");
    } finally {
      setBusy(false);
    }
  };

  const applyPreview = () => {
    if (!preview) return;
    const existing = wallpapers.find((item) => item.imageUrl === preview.imageUrl);
    if (existing) {
      onSelect(existing.id);
      setPreview(null);
      setUrlInput("");
      setTitleInput("");
      return;
    }
    const entry: UrlWallpaper = {
      id: crypto.randomUUID(),
      imageUrl: preview.imageUrl,
      ...(preview.sourceUrl ? { sourceUrl: preview.sourceUrl } : {}),
      ...(titleInput.trim() ? { title: titleInput.trim().slice(0, 140) } : {}),
      ...(preview.author ? { author: preview.author } : {}),
      ...(preview.site ? { site: preview.site } : {}),
      addedAt: Date.now(),
    };
    onAdd(entry);
    setPreview(null);
    setUrlInput("");
    setTitleInput("");
  };

  return (
    <div className="wallpaper-url-section">
      <form className="wallpaper-url-form" onSubmit={(event) => void resolve(event)}>
        <label className="stack-field">
          <span>Add wallpaper from URL</span>
          <div className="wallpaper-url-input-row">
            <input
              type="url"
              aria-label="Wallpaper URL"
              placeholder="Paste image link, Unsplash, Pexels, Wallhaven, Imgur…"
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
              disabled={busy}
            />
            <button type="submit" className="small accent-btn" disabled={busy || !urlInput.trim()}>
              {busy ? "Loading…" : "Fetch"}
            </button>
          </div>
        </label>
        <p className="muted">
          Supports direct image links plus Unsplash, Pexels, Pixabay, Imgur, Wikimedia Commons, Wallhaven, Flickr,
          Reddit, Pinterest, DeviantArt, and pages with OpenGraph images.
        </p>
      </form>

      {error && (
        <p role="alert" className="wallpaper-error">
          {error}
        </p>
      )}

      {preview && (
        <div className="wallpaper-preview-card" role="region" aria-label="Wallpaper preview">
          <img
            src={preview.imageUrl}
            alt={preview.title || "Wallpaper preview"}
            referrerPolicy="no-referrer"
          />
          <div className="wallpaper-preview-meta">
            <span className="muted">
              {preview.site || "Image"} · {preview.width} × {preview.height}
              {preview.author ? ` · ${preview.author}` : ""}
            </span>
            <label className="stack-field">
              <span>Title (optional)</span>
              <input
                type="text"
                aria-label="Wallpaper title"
                maxLength={140}
                placeholder="Give this wallpaper a name"
                value={titleInput}
                onChange={(event) => setTitleInput(event.target.value)}
              />
            </label>
            <div className="row">
              <button type="button" className="small accent-btn" onClick={applyPreview}>
                Save &amp; apply wallpaper
              </button>
              <button
                type="button"
                className="small"
                onClick={() => {
                  setPreview(null);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {wallpapers.length > 0 && (
        <div className="url-wallpaper-gallery" aria-label="Saved URL wallpapers">
          <span className="gallery-label">Saved URL wallpapers ({wallpapers.length})</span>
          <div className="url-wallpaper-grid">
            {wallpapers.map((item) => {
              const selected = isUrlMode && activeId === item.id;
              return (
                <div key={item.id} className={`url-wallpaper-card ${selected ? "is-selected" : ""}`}>
                  <button
                    type="button"
                    className="url-wallpaper-thumb"
                    aria-pressed={selected}
                    aria-label={`Use wallpaper ${item.title || item.site || "from URL"}`}
                    onClick={() => onSelect(item.id)}
                  >
                    <img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    {selected && <span className="selected-pill">Active</span>}
                  </button>
                  <div className="url-wallpaper-info">
                    <span className="url-wallpaper-name" title={item.title || item.imageUrl}>
                      {item.title || item.site || "URL wallpaper"}
                    </span>
                    <button
                      type="button"
                      className="url-wallpaper-remove"
                      aria-label={`Remove wallpaper ${item.title || item.site || "from URL"}`}
                      onClick={() => onRemove(item.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
