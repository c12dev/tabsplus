/**
 * Offline IndexedDB storage + real-time bidirectional sync for TabsPlus Stickies.
 * Syncs live across New Tab, Side Panel, Popup, Pop-out Windows, and Document PiP
 * via BroadcastChannel + chrome.runtime messaging.
 */

import * as React from "react";
import {
  createStickyCollection,
  createStickyNote,
  deleteStickyCollectionFromState,
  duplicateStickyNote,
  normalizeStickyCollection,
  normalizeStickyNote,
  renameStickyCollection,
  sortStickies,
  updateStickyNote,
  type StickiesState,
  type StickyCollection,
  type StickyNote,
  type StickyThemeId,
} from "./stickies-model";

const DB_NAME = "tabsplus-stickies";
const DB_VERSION = 1;
const NOTES_STORE = "notes";
const COLLECTIONS_STORE = "collections";
const SYNC_CHANNEL = "tabsplus-stickies-sync";

const INSTANCE_ID =
  typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `inst-${Date.now()}-${Math.random().toString(36).slice(2)}`;

type SyncPayload = {
  kind: "stickies-sync";
  sourceId: string;
  noteId?: string;
  collectionId?: string;
  at: number;
};

type SyncListener = (payload: SyncPayload) => void;
const localListeners = new Set<SyncListener>();
let sharedChannel: BroadcastChannel | null = null;
let writeChain: Promise<unknown> = Promise.resolve();

function serializeWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn);
  writeChain = next.then(
    () => {},
    () => {},
  );
  return next;
}

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(SYNC_CHANNEL);
      sharedChannel.onmessage = (event: MessageEvent<SyncPayload>) => {
        const data = event.data;
        if (data?.kind === "stickies-sync") {
          for (const listener of localListeners) listener(data);
        }
      };
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function subscribeStickiesSync(listener: SyncListener): () => void {
  getChannel();
  localListeners.add(listener);

  const onRuntimeMessage: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (message) => {
    if (message?.type === "stickies.changed" && message.sourceId !== INSTANCE_ID) {
      listener({
        kind: "stickies-sync",
        sourceId: String(message.sourceId || "ext"),
        noteId: typeof message.noteId === "string" ? message.noteId : undefined,
        collectionId: typeof message.collectionId === "string" ? message.collectionId : undefined,
        at: typeof message.at === "number" ? message.at : Date.now(),
      });
    }
  };

  const hasRuntime = typeof globalThis.chrome?.runtime?.onMessage?.addListener === "function";
  if (hasRuntime) {
    chrome.runtime.onMessage.addListener(onRuntimeMessage);
  }

  return () => {
    localListeners.delete(listener);
    if (hasRuntime) {
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    }
  };
}

function broadcastChange(extra?: { noteId?: string; collectionId?: string }) {
  const payload: SyncPayload = {
    kind: "stickies-sync",
    sourceId: INSTANCE_ID,
    noteId: extra?.noteId,
    collectionId: extra?.collectionId,
    at: Date.now(),
  };

  // Notify same-window hooks immediately
  for (const listener of localListeners) listener(payload);

  // Notify other extension tabs/windows instantaneously via BroadcastChannel
  try {
    getChannel()?.postMessage(payload);
  } catch {
    // ignore closed channel
  }

  // Relay via chrome.runtime for service worker / panel listeners if available
  if (typeof globalThis.chrome?.runtime?.sendMessage === "function") {
    void chrome.runtime
      .sendMessage({
        type: "stickies.changed",
        sourceId: INSTANCE_ID,
        noteId: payload.noteId,
        collectionId: payload.collectionId,
        at: payload.at,
      })
      .catch(() => {});
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(NOTES_STORE)) {
        const notes = db.createObjectStore(NOTES_STORE, { keyPath: "id" });
        notes.createIndex("updatedAt", "updatedAt", { unique: false });
        notes.createIndex("collectionId", "collectionId", { unique: false });
      }
      if (!db.objectStoreNames.contains(COLLECTIONS_STORE)) {
        const cols = db.createObjectStore(COLLECTIONS_STORE, { keyPath: "id" });
        cols.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listStickiesState(): Promise<StickiesState> {
  const db = await openDb();
  try {
    return await new Promise<StickiesState>((resolve, reject) => {
      const tx = db.transaction([NOTES_STORE, COLLECTIONS_STORE], "readonly");
      const notesReq = tx.objectStore(NOTES_STORE).getAll();
      const colsReq = tx.objectStore(COLLECTIONS_STORE).getAll();

      tx.oncomplete = () => {
        const collections = ((colsReq.result as unknown[]) ?? [])
          .map(normalizeStickyCollection)
          .filter((c): c is StickyCollection => c !== null)
          .sort((a, b) => a.createdAt - b.createdAt);
        const validColIds = new Set(collections.map((c) => c.id));
        const notes = sortStickies(
          ((notesReq.result as unknown[]) ?? [])
            .map(normalizeStickyNote)
            .filter((n): n is StickyNote => n !== null)
            .map((n) => (n.collectionId && !validColIds.has(n.collectionId) ? { ...n, collectionId: null } : n)),
        );
        resolve({ notes, collections });
      };
      tx.onabort = () => reject(tx.error || new Error("Could not load Stickies."));
    });
  } finally {
    db.close();
  }
}

export async function getStickyById(id: string): Promise<StickyNote | null> {
  const db = await openDb();
  try {
    return await new Promise<StickyNote | null>((resolve, reject) => {
      const tx = db.transaction(NOTES_STORE, "readonly");
      const req = tx.objectStore(NOTES_STORE).get(id);
      req.onsuccess = () => resolve(normalizeStickyNote(req.result));
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function saveStickyNote(note: StickyNote): Promise<StickyNote> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(NOTES_STORE, "readwrite");
      tx.objectStore(NOTES_STORE).put(note);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not save sticky note."));
    });
  } finally {
    db.close();
  }
  broadcastChange({ noteId: note.id });
  return note;
}

export async function createNewSticky(input?: {
  title?: string;
  text?: string;
  collectionId?: string | null;
  theme?: StickyThemeId;
  fontFamily?: string;
}): Promise<StickyNote> {
  const note = createStickyNote(input);
  return saveStickyNote(note);
}

export function patchStickyNote(
  id: string,
  patch: Partial<Omit<StickyNote, "id" | "createdAt">>,
): Promise<StickyNote | null> {
  return serializeWrite(async () => {
    const existing = await getStickyById(id);
    if (!existing) return null;
    const updated = updateStickyNote(existing, patch);
    return saveStickyNote(updated);
  });
}

export async function duplicateStickyById(id: string): Promise<StickyNote | null> {
  const existing = await getStickyById(id);
  if (!existing) return null;
  const copy = duplicateStickyNote(existing);
  return saveStickyNote(copy);
}

export async function trashStickyById(id: string): Promise<StickyNote | null> {
  return patchStickyNote(id, { trashedAt: Date.now() });
}

export async function restoreStickyById(id: string): Promise<StickyNote | null> {
  return patchStickyNote(id, { trashedAt: null });
}

export async function permanentlyDeleteStickyById(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(NOTES_STORE, "readwrite");
      tx.objectStore(NOTES_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not delete sticky note."));
    });
  } finally {
    db.close();
  }
  broadcastChange({ noteId: id });
}

export async function emptyStickyTrash(): Promise<void> {
  const state = await listStickiesState();
  const trashedIds = state.notes.filter((n) => n.trashedAt !== null).map((n) => n.id);
  if (!trashedIds.length) return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(NOTES_STORE, "readwrite");
      const store = tx.objectStore(NOTES_STORE);
      for (const id of trashedIds) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not empty trash."));
    });
  } finally {
    db.close();
  }
  broadcastChange();
}

export async function createNewStickyCollection(rawName: string): Promise<{
  collection: StickyCollection;
  created: boolean;
}> {
  const state = await listStickiesState();
  const res = createStickyCollection(state.collections, rawName);
  if (!res.created) return { collection: res.collection, created: false };

  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(COLLECTIONS_STORE, "readwrite");
      tx.objectStore(COLLECTIONS_STORE).put(res.collection);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not create collection."));
    });
  } finally {
    db.close();
  }
  broadcastChange({ collectionId: res.collection.id });
  return { collection: res.collection, created: true };
}

export async function renameStickyCollectionById(
  collectionId: string,
  rawName: string,
): Promise<StickyCollection> {
  const state = await listStickiesState();
  const nextCollections = renameStickyCollection(state.collections, collectionId, rawName);
  const updated = nextCollections.find((c) => c.id === collectionId)!;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(COLLECTIONS_STORE, "readwrite");
      tx.objectStore(COLLECTIONS_STORE).put(updated);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not rename collection."));
    });
  } finally {
    db.close();
  }
  broadcastChange({ collectionId });
  return updated;
}

export async function toggleStickyCollectionById(collectionId: string): Promise<void> {
  const state = await listStickiesState();
  const target = state.collections.find((c) => c.id === collectionId);
  if (!target) return;
  const updated: StickyCollection = { ...target, collapsed: !target.collapsed };
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(COLLECTIONS_STORE, "readwrite");
      tx.objectStore(COLLECTIONS_STORE).put(updated);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not update collection."));
    });
  } finally {
    db.close();
  }
  broadcastChange({ collectionId });
}

export async function deleteStickyCollectionById(
  collectionId: string,
  mode: "uncategorize" | "trash-notes" = "uncategorize",
): Promise<void> {
  const state = await listStickiesState();
  const next = deleteStickyCollectionFromState(state, collectionId, mode);
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([NOTES_STORE, COLLECTIONS_STORE], "readwrite");
      tx.objectStore(COLLECTIONS_STORE).delete(collectionId);
      const notesStore = tx.objectStore(NOTES_STORE);
      for (const note of next.notes) {
        notesStore.put(note);
      }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not delete collection."));
    });
  } finally {
    db.close();
  }
  broadcastChange({ collectionId });
}

export async function openStickyPopout(noteId: string): Promise<void> {
  if (typeof globalThis.chrome?.runtime?.sendMessage === "function") {
    try {
      const res = await chrome.runtime.sendMessage({ type: "stickies.popout", noteId });
      if (res?.ok) return;
    } catch {
      // fall through to direct window fallback
    }
  }
  const url =
    typeof globalThis.chrome?.runtime?.getURL === "function"
      ? chrome.runtime.getURL(`sticky.html?id=${encodeURIComponent(noteId)}`)
      : `sticky.html?id=${encodeURIComponent(noteId)}`;
  if (typeof globalThis.chrome?.windows?.create === "function") {
    const note = await getStickyById(noteId).catch(() => null);
    const width = note?.windowBounds?.width ?? 340;
    const height = note?.collapsed ? 74 : note?.windowBounds?.height ?? 380;
    await chrome.windows.create({
      url,
      type: "popup",
      width,
      height,
      ...(note?.windowBounds?.left !== undefined ? { left: note.windowBounds.left } : {}),
      ...(note?.windowBounds?.top !== undefined ? { top: note.windowBounds.top } : {}),
      focused: true,
    });
    return;
  }
  window.open(url, `tabsplus-sticky-${noteId}`, "popup,width=340,height=380");
}

export function useStickiesStore() {
  const [state, setState] = React.useState<StickiesState>({ notes: [], collections: [] });
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(() => {
    void listStickiesState()
      .then((loaded) => {
        setState(loaded);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    refresh();
    return subscribeStickiesSync(() => {
      refresh();
    });
  }, [refresh]);

  return {
    notes: state.notes,
    collections: state.collections,
    loading,
    refresh,
  };
}

export function useStickyNote(noteId: string | null) {
  const [note, setNote] = React.useState<StickyNote | null>(null);
  const [collections, setCollections] = React.useState<StickyCollection[]>([]);
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(() => {
    if (!noteId) {
      setNote(null);
      setLoading(false);
      return;
    }
    void listStickiesState()
      .then((loaded) => {
        setCollections(loaded.collections);
        setNote(loaded.notes.find((n) => n.id === noteId) ?? null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [noteId]);

  React.useEffect(() => {
    refresh();
    return subscribeStickiesSync((payload) => {
      if (!payload.noteId || payload.noteId === noteId || payload.collectionId) {
        refresh();
      }
    });
  }, [noteId, refresh]);

  return { note, collections, loading, refresh };
}
