import { readCapture } from "../capture-store";
import { parseCanvas, type CanvasDoc } from "./canvas";

export interface CanvasImage {
  image: HTMLImageElement;
  blob: Blob;
  name: string;
}

export interface SavedCanvasAsset {
  blob: Blob;
  name: string;
}

export interface SavedCanvasRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  editable: boolean;
  width: number;
  height: number;
  docJson: string;
  baseBlob: Blob | null;
  baseName: string | null;
  assets: Record<string, SavedCanvasAsset>;
  previewBlob: Blob;
}

export interface SavedCanvasSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  editable: boolean;
  width: number;
  height: number;
  previewBlob: Blob;
}

export type CanvasSource =
  | { kind: "saved"; id: string }
  | { kind: "capture"; id: string }
  | null;

export interface LoadedCanvas {
  id: string | null;
  title: string | null;
  base: CanvasImage | null;
  images: Map<string, CanvasImage>;
  doc: CanvasDoc;
}

const DB_NAME = "tabsplus-canvases";
const STORE = "canvases";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function parseCanvasSource(search: string): CanvasSource {
  const params = new URLSearchParams(search);
  const id = params.get("id");
  const capture = params.get("capture");
  if (id) return { kind: "saved", id };
  if (capture) return { kind: "capture", id: capture };
  return null;
}

export async function imageFromBlob(blob: Blob, name: string): Promise<CanvasImage> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("This canvas or image could not be opened."));
      image.src = url;
    });
    return { image, blob, name };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function saveCanvasRecord(record: SavedCanvasRecord): Promise<SavedCanvasRecord> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not save canvas."));
    });
    return record;
  } finally {
    db.close();
  }
}

export async function getCanvasRecord(id: string): Promise<SavedCanvasRecord | null> {
  const db = await openDb();
  try {
    return await new Promise<SavedCanvasRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve((req.result as SavedCanvasRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listCanvasSummaries(): Promise<SavedCanvasSummary[]> {
  const db = await openDb();
  try {
    return await new Promise<SavedCanvasSummary[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => {
        const records = (req.result as SavedCanvasRecord[] | undefined) ?? [];
        records.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(
          records.map(({ id, title, createdAt, updatedAt, editable, width, height, previewBlob }) => ({
            id,
            title,
            createdAt,
            updatedAt,
            editable,
            width,
            height,
            previewBlob,
          })),
        );
      };
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function duplicateCanvasRecord(id: string): Promise<SavedCanvasRecord | null> {
  const existing = await getCanvasRecord(id);
  if (!existing) return null;
  const now = Date.now();
  const copy: SavedCanvasRecord = {
    ...existing,
    id: crypto.randomUUID(),
    title: `${existing.title} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  return saveCanvasRecord(copy);
}

export async function deleteCanvasRecord(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not delete canvas."));
    });
  } finally {
    db.close();
  }
}

export async function loadCanvasSource(source: CanvasSource): Promise<LoadedCanvas> {
  const images = new Map<string, CanvasImage>();
  if (!source) {
    return { id: null, title: null, base: null, images, doc: parseCanvas(null) };
  }
  if (source.kind === "capture") {
    const staged = await readCapture(source.id);
    if (!staged) throw new Error("This captured screenshot expired. Capture it again.");
    const base = await imageFromBlob(staged.blob, `${staged.title || "screenshot"}.png`);
    return {
      id: null,
      title: staged.title || "Screenshot",
      base,
      images,
      doc: parseCanvas(null),
    };
  }
  const record = await getCanvasRecord(source.id);
  if (!record) throw new Error("This saved canvas could not be found.");
  const doc = record.editable ? parseCanvas(record.docJson) : parseCanvas(null);
  const baseBlob = record.editable ? record.baseBlob : record.previewBlob;
  const baseName = record.editable ? record.baseName || "image.png" : `${record.title || "canvas"}.png`;
  const base = baseBlob ? await imageFromBlob(baseBlob, baseName) : null;
  if (record.editable) {
    const refs = new Set(doc.nodes.flatMap((n) => (n.type === "image" ? [n.asset] : [])));
    for (const ref of refs) {
      const asset = record.assets[ref];
      if (asset?.blob) {
        images.set(ref, await imageFromBlob(asset.blob, asset.name || ref));
      }
    }
  }
  return {
    id: record.id,
    title: record.title,
    base,
    images,
    doc,
  };
}
