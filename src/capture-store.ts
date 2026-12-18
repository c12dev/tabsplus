// Pass screenshots from the service worker to the capture page without putting
// image bytes in URLs or Chrome storage.

export type StagedCapture = {
  id: string;
  blob: Blob;
  title: string;
  action?: "clipboard" | "folder";
  createdAt: number;
};

const DB_NAME = "tabsplus-capture-staging";
const STORE = "captures";
const TTL_MS = 24 * 60 * 60 * 1000;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function stageCapture(entry: Omit<StagedCapture, "id" | "createdAt">): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      // Prune expired entries opportunistically
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const val = cursor.value as StagedCapture;
          if (!val || now - val.createdAt > TTL_MS) cursor.delete();
          cursor.continue();
        }
      };
      store.put({ ...entry, id, createdAt: now } satisfies StagedCapture);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("Could not stage screenshot."));
    });
    return id;
  } finally {
    db.close();
  }
}

export async function readCapture(id: string): Promise<StagedCapture | null> {
  const db = await openDb();
  try {
    return await new Promise<StagedCapture | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => {
        const entry = req.result as StagedCapture | undefined;
        resolve(entry && Date.now() - entry.createdAt <= TTL_MS ? entry : null);
      };
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
