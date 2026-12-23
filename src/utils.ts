export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Build a Chrome match pattern (`scheme://host/*`) for an http(s) URL. */
export function originPatternForUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

/**
 * Request optional per-origin host permissions in response to a user gesture.
 * Resolves `true` if already granted or if the user approves.
 */
export async function ensureOriginsPermission(urlsOrPatterns: string[]): Promise<boolean> {
  const patterns = [
    ...new Set(
      urlsOrPatterns
        .map((entry) => (entry.endsWith("/*") ? entry : originPatternForUrl(entry)))
        .filter((entry): entry is string => Boolean(entry)),
    ),
  ];
  if (!patterns.length || !globalThis.chrome?.permissions) return true;
  try {
    const already = await chrome.permissions.contains({ origins: patterns });
    if (already) return true;
    return await chrome.permissions.request({ origins: patterns });
  } catch {
    return false;
  }
}
