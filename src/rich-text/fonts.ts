/**
 * Bundled Google Fonts (100% offline via @fontsource/*, strictly Chrome MV3 CSP-safe).
 * Shared by the unified Canvas Text tool and TabsPlus Stickies.
 */

export interface BundledFont {
  id: string;
  name: string;
  family: string;
  cssFamily: string;
  category: "sans" | "serif" | "mono";
}

export const GOOGLE_FONTS: readonly BundledFont[] = [
  {
    id: "inter",
    name: "Inter",
    family: "Inter",
    cssFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "roboto",
    name: "Roboto",
    family: "Roboto",
    cssFamily: "'Roboto', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "open-sans",
    name: "Open Sans",
    family: "Open Sans",
    cssFamily: "'Open Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "lato",
    name: "Lato",
    family: "Lato",
    cssFamily: "'Lato', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "poppins",
    name: "Poppins",
    family: "Poppins",
    cssFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "dm-sans",
    name: "DM Sans",
    family: "DM Sans",
    cssFamily: "'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "montserrat",
    name: "Montserrat",
    family: "Montserrat",
    cssFamily: "'Montserrat', -apple-system, BlinkMacSystemFont, sans-serif",
    category: "sans",
  },
  {
    id: "merriweather",
    name: "Merriweather",
    family: "Merriweather",
    cssFamily: "'Merriweather', Georgia, serif",
    category: "serif",
  },
  {
    id: "playfair-display",
    name: "Playfair Display",
    family: "Playfair Display",
    cssFamily: "'Playfair Display', Georgia, serif",
    category: "serif",
  },
  {
    id: "jetbrains-mono",
    name: "JetBrains Mono",
    family: "JetBrains Mono",
    cssFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    category: "mono",
  },
] as const;

export const DEFAULT_FONT_ID = "inter";

const FONT_BY_ID = new Map(GOOGLE_FONTS.map((f) => [f.id, f]));
const FONT_BY_FAMILY = new Map(GOOGLE_FONTS.map((f) => [f.family.toLowerCase(), f]));

export function getBundledFont(idOrFamily?: string | null): BundledFont {
  if (!idOrFamily) return GOOGLE_FONTS[0];
  const direct = FONT_BY_ID.get(idOrFamily);
  if (direct) return direct;
  const cleaned = idOrFamily.split(",")[0]?.replace(/['"]/g, "").trim().toLowerCase();
  if (cleaned) {
    const byFamily = FONT_BY_FAMILY.get(cleaned);
    if (byFamily) return byFamily;
  }
  return GOOGLE_FONTS[0];
}

export function getFontCssFamily(idOrFamily?: string | null): string {
  return getBundledFont(idOrFamily).cssFamily;
}

export function isValidFontId(id: unknown): id is string {
  return typeof id === "string" && FONT_BY_ID.has(id);
}
