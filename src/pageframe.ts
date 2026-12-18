import { getCaptureSettings } from "./capture-settings";
import { dataUrlToBlob } from "./capture";

type Rect = { x: number; y: number; width: number; height: number };
type Viewport = { viewportWidth: number; viewportHeight: number };
type Metrics = Viewport & { width: number; height: number; clientWidth: number; clientHeight: number; overflowScroll: boolean; clipped: boolean };
type ElementRect = Rect & { visible: Rect; scrollLeft?: number; scrollTop?: number };
type Tile = { x: number; y: number; crop: Rect };
type Job = { url: string; deadline: number };
export type PageImage = { url: string; alt?: string; width?: number; height?: number };
export type PageImageJob = { title: string; source: string; images: PageImage[]; deadline: number };

const pickKey = (tabId: number) => `containerPick:${tabId}`;
const pickScript = "pageframe/pick.js";
const pageScript = "pageframe/page.js";
let takingScreenshot = false;

async function tellPage<T>(tabId: number, type: string, args: object = {}): Promise<T> {
  const reply = await chrome.tabs.sendMessage(tabId, { type, ...args }, { frameId: 0 });
  if (!reply?.ok) throw new Error(reply?.error || "The page stopped responding. Try the capture again.");
  return reply;
}

export async function startContainerPick(tab: chrome.tabs.Tab) {
  if (!tab.id || !tab.url || !/^https?:\/\//.test(tab.url)) throw new Error("Open a regular web page to select a container.");
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [pickScript] });
  const key = pickKey(tab.id);
  await chrome.storage.session.set({ [key]: { url: tab.url, deadline: Date.now() + 5 * 60 * 1000 } satisfies Job });
  try {
    await tellPage(tab.id, "START_CONTAINER_PICK", { intent: "image", extent: "full" });
  } catch (cause) {
    await chrome.storage.session.remove(key);
    throw cause;
  }
}

export async function inspectPageImages(tab: chrome.tabs.Tab) {
  if (!tab.id || !tab.url || !/^https?:\/\//.test(tab.url)) throw new Error("Open a regular web page to find images.");
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [pageScript] });
  const settings = await getCaptureSettings();
  const { images } = await tellPage<{ images: PageImage[] }>(tab.id, "COLLECT_IMAGES", {
    minWidth: settings.imageMinWidth, minHeight: settings.imageMinHeight, includeBackground: settings.imageIncludeBackground,
  });
  const urls = new Set<string>();
  const candidates = images.filter((image) => {
    if (!/^https?:\/\//i.test(image.url) || image.url.length > 4096 || urls.has(image.url)) return false;
    urls.add(image.url);
    return true;
  }).slice(0, 100).map((image) => ({ ...image, alt: image.alt?.slice(0, 240) }));
  const now = Date.now();
  const key = `pageImages:${crypto.randomUUID()}`;
  const jobs = Object.entries(await chrome.storage.session.get() as Record<string, PageImageJob>).filter(([name]) => name.startsWith("pageImages:"));
  const expired = jobs.filter(([, job]) => job.deadline <= now).map(([name]) => name);
  const older = jobs.filter(([, job]) => job.deadline > now).sort((a, b) => b[1].deadline - a[1].deadline).slice(9).map(([name]) => name);
  if (expired.length || older.length) await chrome.storage.session.remove([...expired, ...older]);
  await chrome.storage.session.set({ [key]: { title: tab.title || "Current page", source: tab.url, images: candidates, deadline: now + 30 * 60 * 1000 } satisfies PageImageJob });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`page-images.html?${new URLSearchParams({ key })}`) });
  return candidates.length;
}

export async function acceptContainerPick(sender: chrome.runtime.MessageSender): Promise<chrome.tabs.Tab | null> {
  const tab = sender.tab;
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !tab?.id) return null;
  const key = pickKey(tab.id);
  const job = (await chrome.storage.session.get(key))[key] as Job | undefined;
  if (!job) return null;
  await chrome.storage.session.remove(key);
  return sender.url === job.url && tab.url === job.url && Date.now() < job.deadline ? tab : null;
}

chrome.tabs.onRemoved.addListener((tabId) => { void chrome.storage.session.remove(pickKey(tabId)); });

async function captureBitmap(tab: chrome.tabs.Tab) {
  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (active?.id !== tab.id || active?.url !== tab.url) {
    throw new Error("The active page changed. Return to that page and try again.");
  }
  const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  return createImageBitmap(await dataUrlToBlob(url));
}

function stops(length: number, viewport: number) {
  const offsets = [];
  const last = Math.max(0, length - viewport);
  for (let position = 0; position < last && offsets.length <= 120; position += viewport) offsets.push(position);
  return [...offsets, last];
}

function assertCovered(tiles: Tile[], width: number, height: number) {
  const edges = [...new Set([0, height, ...tiles.flatMap((tile) => [tile.y, tile.y + tile.crop.height])])].sort((a, b) => a - b);
  for (let i = 1; i < edges.length; i++) {
    if (edges[i] - edges[i - 1] <= 1) continue;
    const y = (edges[i - 1] + edges[i]) / 2;
    if (y < 0 || y > height) continue;
    const spans = tiles.filter((tile) => tile.y <= y && tile.y + tile.crop.height >= y).sort((a, b) => a.x - b.x);
    let right = 0;
    for (const tile of spans) {
      if (tile.x > right + 1) break;
      right = Math.max(right, tile.x + tile.crop.width);
    }
    if (right < width - 1) throw new Error("Part of this container could not be brought into view. Try a smaller container.");
  }
}

export async function captureContainer(tab: chrome.tabs.Tab): Promise<Blob> {
  if (takingScreenshot) throw new Error("Another container screenshot is in progress.");
  takingScreenshot = true;
  const tabId = tab.id!;
  let prepared = false;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [pageScript] });
    const settings = await getCaptureSettings();
    await tellPage(tabId, "PREPARE", { hideScrollbars: settings.hideScrollbars });
    prepared = true;
    let metrics = await tellPage<Metrics>(tabId, "ELEMENT_METRICS");
    if (metrics.clipped) metrics = await tellPage<Metrics>(tabId, "EXPAND_ELEMENT");
    if (settings.hideFixedAfterFirst) await tellPage(tabId, "HIDE_FIXED");
    await tellPage(tabId, "REVEAL_ELEMENT_OFFSET", { x: 0, y: 0 });
    const first = await tellPage<ElementRect>(tabId, "ELEMENT_VIEWPORT_RECT");
    const available = first.visible;
    if (available.width < 2 || available.height < 2) throw new Error("The selected container is hidden.");
    const xs = stops(metrics.width, Math.max(1, Math.floor(Math.min(metrics.clientWidth, available.width)) - 1));
    const ys = stops(metrics.height, Math.max(1, Math.floor(Math.min(metrics.clientHeight, available.height)) - 1));
    if (xs.length * ys.length > 120) throw new Error("This container is too large. Try selecting a smaller container.");
    const tiles: Tile[] = [];
    let canvas: OffscreenCanvas | undefined;
    for (const y of ys) for (const x of xs) {
      await tellPage(tabId, "REVEAL_ELEMENT_OFFSET", { x, y });
      const rect = await tellPage<ElementRect>(tabId, "ELEMENT_VIEWPORT_RECT");
      const crop = rect.visible;
      if (crop.width < 2 || crop.height < 2) continue;
      await new Promise((resolve) => setTimeout(resolve, Math.max(560, settings.stitchWaitMs)));
      const bitmap = await captureBitmap(tab);
      try {
        const scaleX = bitmap.width / metrics.viewportWidth;
        const scaleY = bitmap.height / metrics.viewportHeight;
        const width = metrics.width * scaleX;
        const height = metrics.height * scaleY;
        const fit = Math.min(1, 16384 / Math.max(width, height), Math.sqrt(40_000_000 / (width * height)));
        canvas ??= new OffscreenCanvas(Math.max(1, Math.round(width * fit)), Math.max(1, Math.round(height * fit)));
        const dx = (metrics.overflowScroll ? rect.scrollLeft || 0 : 0) + crop.x - rect.x;
        const dy = (metrics.overflowScroll ? rect.scrollTop || 0 : 0) + crop.y - rect.y;
        canvas.getContext("2d")!.drawImage(
          bitmap, crop.x * scaleX, crop.y * scaleY, crop.width * scaleX, crop.height * scaleY,
          dx * scaleX * fit, dy * scaleY * fit, crop.width * scaleX * fit, crop.height * scaleY * fit,
        );
        tiles.push({ x: dx, y: dy, crop });
      } finally { bitmap.close(); }
    }
    if (!canvas) throw new Error("Nothing was captured.");
    assertCovered(tiles, metrics.width, metrics.height);
    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    if (prepared) await tellPage(tabId, "RESTORE").catch(() => {});
    takingScreenshot = false;
  }
}
