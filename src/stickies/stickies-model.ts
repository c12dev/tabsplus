/**
 * Pure domain model for TabsPlus Stickies (Apple Stickies-inspired rich notes + collections).
 * Zero DOM or chrome.* dependencies for direct unit testing.
 */

import { DEFAULT_FONT_ID, getBundledFont } from "../rich-text/fonts";
import {
  clampPadding,
  ensureRichDoc,
  firstLineTitle,
  nearestBorderWidth,
  plainTextToRichDoc,
  richDocToPlainText,
  type RichTextDoc,
} from "../rich-text/tiptap-utils";

export const MAX_COLLECTION_NAME = 48;
export const MAX_COLLECTIONS = 40;
export const MAX_STICKY_TITLE = 120;

export type StickyThemeId = "yellow" | "blue" | "green" | "pink" | "purple" | "graphite";
export type StickyFontSizeId = "sm" | "md" | "lg";

export interface StickyTheme {
  id: StickyThemeId;
  name: string;
  swatch: string;
  bg: string;
  bgTranslucent: string;
  header: string;
  headerTranslucent: string;
  ink: string;
  muted: string;
  defaultBorder: string;
  dark: boolean;
}

export const STICKY_THEMES: readonly StickyTheme[] = [
  {
    id: "yellow",
    name: "Yellow",
    swatch: "#fae678",
    bg: "#fef5b6",
    bgTranslucent: "rgba(254, 245, 182, 0.86)",
    header: "#f8e26b",
    headerTranslucent: "rgba(248, 226, 107, 0.9)",
    ink: "#2b2408",
    muted: "#6e5f1e",
    defaultBorder: "#dfc549",
    dark: false,
  },
  {
    id: "blue",
    name: "Blue",
    swatch: "#a8d8ff",
    bg: "#daf0ff",
    bgTranslucent: "rgba(218, 240, 255, 0.86)",
    header: "#b5dfff",
    headerTranslucent: "rgba(181, 223, 255, 0.9)",
    ink: "#0c2540",
    muted: "#3b5f85",
    defaultBorder: "#83bee8",
    dark: false,
  },
  {
    id: "green",
    name: "Green",
    swatch: "#a6e6b4",
    bg: "#dbf7e0",
    bgTranslucent: "rgba(219, 247, 224, 0.86)",
    header: "#b8ebc2",
    headerTranslucent: "rgba(184, 235, 194, 0.9)",
    ink: "#0f2f1a",
    muted: "#3c694a",
    defaultBorder: "#82cf94",
    dark: false,
  },
  {
    id: "pink",
    name: "Pink",
    swatch: "#ffb8d4",
    bg: "#ffe3ef",
    bgTranslucent: "rgba(255, 227, 239, 0.86)",
    header: "#ffc6de",
    headerTranslucent: "rgba(255, 198, 222, 0.9)",
    ink: "#3a1023",
    muted: "#7c3c58",
    defaultBorder: "#e898ba",
    dark: false,
  },
  {
    id: "purple",
    name: "Purple",
    swatch: "#ceb5ff",
    bg: "#ede3ff",
    bgTranslucent: "rgba(237, 227, 255, 0.86)",
    header: "#d9c4ff",
    headerTranslucent: "rgba(217, 196, 255, 0.9)",
    ink: "#241142",
    muted: "#5d4287",
    defaultBorder: "#b196e8",
    dark: false,
  },
  {
    id: "graphite",
    name: "Graphite",
    swatch: "#333945",
    bg: "#232730",
    bgTranslucent: "rgba(35, 39, 48, 0.88)",
    header: "#191d24",
    headerTranslucent: "rgba(25, 29, 36, 0.92)",
    ink: "#f1f5f9",
    muted: "#9aa6b8",
    defaultBorder: "#454d5e",
    dark: true,
  },
] as const;

export const STICKY_FONT_SIZES: Record<StickyFontSizeId, number> = {
  sm: 13,
  md: 15,
  lg: 18,
};

const THEME_MAP = new Map(STICKY_THEMES.map((t) => [t.id, t]));

export function getStickyTheme(id?: string | null): StickyTheme {
  return (id && THEME_MAP.get(id as StickyThemeId)) || STICKY_THEMES[0];
}

export interface StickyWindowBounds {
  left?: number;
  top?: number;
  width: number;
  height: number;
  expandedHeight?: number;
}

export interface StickyCollection {
  id: string;
  name: string;
  collapsed: boolean;
  createdAt: number;
}

export interface StickyNote {
  id: string;
  title: string;
  richDoc: RichTextDoc;
  plainText: string;
  collectionId: string | null;
  theme: StickyThemeId;
  translucent: boolean;
  fontFamily: string;
  fontSize: StickyFontSizeId;
  borderWidth: number;
  borderColor: string;
  padding: number;
  pinned: boolean;
  collapsed: boolean;
  trashedAt: number | null;
  windowBounds?: StickyWindowBounds;
  createdAt: number;
  updatedAt: number;
}

export interface StickiesState {
  notes: StickyNote[];
  collections: StickyCollection[];
}

export interface StickyFilter {
  query?: string;
  theme?: StickyThemeId | "all";
  collectionId?: string | "all" | "uncategorized";
  pinnedOnly?: boolean;
  onlyTrashed?: boolean;
}

function makeId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function cleanCollectionName(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_COLLECTION_NAME);
}

export function cleanStickyTitle(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_STICKY_TITLE);
}

export function getStickyDisplayTitle(note: Pick<StickyNote, "title" | "plainText">): string {
  const explicit = cleanStickyTitle(note.title);
  if (explicit) return explicit;
  return firstLineTitle(note.plainText, "Untitled Sticky");
}

export function createStickyNote(input: {
  id?: string;
  title?: string;
  text?: string;
  richDoc?: RichTextDoc;
  collectionId?: string | null;
  theme?: StickyThemeId;
  translucent?: boolean;
  fontFamily?: string;
  fontSize?: StickyFontSizeId;
  borderWidth?: number;
  borderColor?: string;
  padding?: number;
  pinned?: boolean;
  now?: number;
} = {}): StickyNote {
  const now = input.now ?? Date.now();
  const theme = getStickyTheme(input.theme);
  const richDoc = input.richDoc
    ? ensureRichDoc(input.richDoc, input.text ?? "")
    : plainTextToRichDoc(input.text ?? "");
  const plainText = richDocToPlainText(richDoc);

  return {
    id: input.id || makeId("sticky"),
    title: cleanStickyTitle(input.title ?? ""),
    richDoc,
    plainText,
    collectionId: input.collectionId ?? null,
    theme: theme.id,
    translucent: input.translucent === true,
    fontFamily: getBundledFont(input.fontFamily ?? DEFAULT_FONT_ID).id,
    fontSize: input.fontSize && input.fontSize in STICKY_FONT_SIZES ? input.fontSize : "md",
    borderWidth: input.borderWidth !== undefined ? nearestBorderWidth(input.borderWidth) : 1,
    borderColor:
      typeof input.borderColor === "string" && /^#[\da-f]{6}$/i.test(input.borderColor)
        ? input.borderColor
        : theme.defaultBorder,
    padding: clampPadding(input.padding ?? 14),
    pinned: input.pinned === true,
    collapsed: false,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function updateStickyNote(
  note: StickyNote,
  patch: Partial<Omit<StickyNote, "id" | "createdAt">>,
  now = Date.now(),
): StickyNote {
  const nextRichDoc = patch.richDoc ? ensureRichDoc(patch.richDoc, note.plainText) : note.richDoc;
  const nextPlain =
    patch.richDoc !== undefined
      ? richDocToPlainText(nextRichDoc)
      : patch.plainText !== undefined
        ? patch.plainText
        : note.plainText;

  const nextTheme = patch.theme ? getStickyTheme(patch.theme) : getStickyTheme(note.theme);
  // If theme changed and borderColor was still the previous theme's default, follow the new theme's default border
  const prevTheme = getStickyTheme(note.theme);
  let nextBorderColor = patch.borderColor ?? note.borderColor;
  if (patch.theme && patch.borderColor === undefined && note.borderColor.toLowerCase() === prevTheme.defaultBorder.toLowerCase()) {
    nextBorderColor = nextTheme.defaultBorder;
  }

  return {
    ...note,
    ...patch,
    title: patch.title !== undefined ? patch.title.slice(0, MAX_STICKY_TITLE) : note.title,
    richDoc: nextRichDoc,
    plainText: nextPlain,
    theme: nextTheme.id,
    fontFamily: patch.fontFamily !== undefined ? getBundledFont(patch.fontFamily).id : note.fontFamily,
    fontSize:
      patch.fontSize !== undefined && patch.fontSize in STICKY_FONT_SIZES
        ? patch.fontSize
        : note.fontSize,
    borderWidth:
      patch.borderWidth !== undefined ? nearestBorderWidth(patch.borderWidth) : note.borderWidth,
    borderColor: /^#[\da-f]{6}$/i.test(nextBorderColor) ? nextBorderColor : nextTheme.defaultBorder,
    padding: patch.padding !== undefined ? clampPadding(patch.padding) : note.padding,
    updatedAt: now,
  };
}

export function duplicateStickyNote(note: StickyNote, now = Date.now()): StickyNote {
  const display = getStickyDisplayTitle(note);
  return {
    ...note,
    id: makeId("sticky"),
    title: `${display} (Copy)`.slice(0, MAX_STICKY_TITLE),
    pinned: false,
    collapsed: false,
    trashedAt: null,
    windowBounds: note.windowBounds
      ? {
          ...note.windowBounds,
          left: note.windowBounds.left !== undefined ? note.windowBounds.left + 28 : undefined,
          top: note.windowBounds.top !== undefined ? note.windowBounds.top + 28 : undefined,
        }
      : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeStickyCollection(raw: unknown): StickyCollection | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<StickyCollection>;
  const name = cleanCollectionName(obj.name ?? "");
  if (!name) return null;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 64) : makeId("scol");
  return {
    id,
    name,
    collapsed: obj.collapsed === true,
    createdAt: typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
  };
}

export function normalizeStickyNote(raw: unknown): StickyNote | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<StickyNote>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 64) : makeId("sticky");
  const theme = getStickyTheme(obj.theme);
  const richDoc = ensureRichDoc(obj.richDoc, typeof obj.plainText === "string" ? obj.plainText : "");
  const plainText = richDocToPlainText(richDoc);
  const now = Date.now();
  return {
    id,
    title: typeof obj.title === "string" ? obj.title.slice(0, MAX_STICKY_TITLE) : "",
    richDoc,
    plainText,
    collectionId: typeof obj.collectionId === "string" && obj.collectionId.trim() ? obj.collectionId : null,
    theme: theme.id,
    translucent: obj.translucent === true,
    fontFamily: getBundledFont(obj.fontFamily).id,
    fontSize: obj.fontSize && obj.fontSize in STICKY_FONT_SIZES ? obj.fontSize : "md",
    borderWidth: obj.borderWidth !== undefined ? nearestBorderWidth(obj.borderWidth) : 1,
    borderColor:
      typeof obj.borderColor === "string" && /^#[\da-f]{6}$/i.test(obj.borderColor)
        ? obj.borderColor
        : theme.defaultBorder,
    padding: clampPadding(obj.padding ?? 14),
    pinned: obj.pinned === true,
    collapsed: obj.collapsed === true,
    trashedAt: typeof obj.trashedAt === "number" && Number.isFinite(obj.trashedAt) ? obj.trashedAt : null,
    windowBounds:
      obj.windowBounds &&
      typeof obj.windowBounds === "object" &&
      Number.isFinite(obj.windowBounds.width) &&
      Number.isFinite(obj.windowBounds.height)
        ? {
            width: Math.max(240, Math.min(1200, Math.round(obj.windowBounds.width))),
            height: Math.max(70, Math.min(1200, Math.round(obj.windowBounds.height))),
            ...(Number.isFinite(obj.windowBounds.left) ? { left: Math.round(obj.windowBounds.left!) } : {}),
            ...(Number.isFinite(obj.windowBounds.top) ? { top: Math.round(obj.windowBounds.top!) } : {}),
            ...(Number.isFinite(obj.windowBounds.expandedHeight)
              ? { expandedHeight: Math.max(180, Math.min(1200, Math.round(obj.windowBounds.expandedHeight!))) }
              : {}),
          }
        : undefined,
    createdAt: typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : now,
  };
}

export function createStickyCollection(
  collections: StickyCollection[],
  rawName: string,
  now = Date.now(),
): { collections: StickyCollection[]; collection: StickyCollection; created: boolean } {
  const name = cleanCollectionName(rawName);
  if (!name) throw new Error("Enter a collection name.");
  const existing = collections.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    return { collections, collection: existing, created: false };
  }
  if (collections.length >= MAX_COLLECTIONS) {
    throw new Error(`You can create up to ${MAX_COLLECTIONS} collections.`);
  }
  const collection: StickyCollection = {
    id: makeId("scol"),
    name,
    collapsed: false,
    createdAt: now,
  };
  return {
    collections: [...collections, collection],
    collection,
    created: true,
  };
}

export function renameStickyCollection(
  collections: StickyCollection[],
  collectionId: string,
  rawName: string,
): StickyCollection[] {
  const name = cleanCollectionName(rawName);
  if (!name) throw new Error("Enter a collection name.");
  const target = collections.find((c) => c.id === collectionId);
  if (!target) throw new Error("Collection not found.");
  const collision = collections.find(
    (c) => c.id !== collectionId && c.name.toLowerCase() === name.toLowerCase(),
  );
  if (collision) throw new Error(`A collection named "${collision.name}" already exists.`);
  return collections.map((c) => (c.id === collectionId ? { ...c, name } : c));
}

export function deleteStickyCollectionFromState(
  state: StickiesState,
  collectionId: string,
  mode: "uncategorize" | "trash-notes" = "uncategorize",
  now = Date.now(),
): StickiesState {
  if (!state.collections.some((c) => c.id === collectionId)) return state;
  return {
    collections: state.collections.filter((c) => c.id !== collectionId),
    notes: state.notes.map((n) => {
      if (n.collectionId !== collectionId) return n;
      if (mode === "trash-notes") {
        return { ...n, collectionId: null, trashedAt: now, updatedAt: now };
      }
      return { ...n, collectionId: null, updatedAt: now };
    }),
  };
}

export function sortStickies(notes: StickyNote[]): StickyNote[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export function filterStickies(
  notes: StickyNote[],
  collections: StickyCollection[],
  filter: StickyFilter = {},
): StickyNote[] {
  const query = (filter.query ?? "").trim().toLowerCase();
  const colNameById = new Map(collections.map((c) => [c.id, c.name.toLowerCase()]));

  return sortStickies(
    notes.filter((note) => {
      if (filter.onlyTrashed) {
        if (note.trashedAt === null) return false;
      } else {
        if (note.trashedAt !== null) return false;
      }
      if (filter.pinnedOnly && !note.pinned) return false;
      if (filter.theme && filter.theme !== "all" && note.theme !== filter.theme) return false;
      if (filter.collectionId && filter.collectionId !== "all") {
        if (filter.collectionId === "uncategorized") {
          if (note.collectionId !== null) return false;
        } else if (note.collectionId !== filter.collectionId) {
          return false;
        }
      }
      if (query) {
        const title = getStickyDisplayTitle(note).toLowerCase();
        const body = note.plainText.toLowerCase();
        const themeName = getStickyTheme(note.theme).name.toLowerCase();
        const colName = note.collectionId ? colNameById.get(note.collectionId) ?? "" : "stickies";
        if (
          !title.includes(query) &&
          !body.includes(query) &&
          !themeName.includes(query) &&
          !colName.includes(query)
        ) {
          return false;
        }
      }
      return true;
    }),
  );
}
