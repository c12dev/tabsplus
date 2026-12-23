import { getCaptureSettings } from "./capture-settings";

// Screenshot & web image capture helpers for TabsPlus.

/**
 * Runs inside the target page: Shadow DOM area selector with pointer capture,
 * live pixel dimension readout, and Escape cancellation.
 */
export function pickArea(): Promise<{
  x: number;
  y: number;
  w: number;
  h: number;
  vw: number;
  vh: number;
} | null> {
  return new Promise((resolve) => {
    const existing = document.getElementById("__tabsplus_area_picker");
    if (existing) existing.remove();

    const host = document.createElement("div");
    host.id = "__tabsplus_area_picker";
    host.setAttribute("data-pageframe-ignore", "1");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;";
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      .overlay { position:fixed; inset:0; cursor:crosshair; background:rgba(8,17,31,0.22); user-select:none; }
      .hud {
        position:fixed; top:16px; left:50%; transform:translateX(-50%);
        padding:8px 14px; border-radius:999px;
        background:rgba(15,28,49,0.92); color:#f5f8fc;
        font:500 13px/1.2 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;
        box-shadow:0 12px 30px rgba(0,0,0,0.35); pointer-events:none;
        display:flex; gap:10px; align-items:center;
      }
      .hud span { opacity:0.7; font-size:12px; }
      .box {
        position:fixed; border:2px solid #ffffff;
        box-shadow:0 0 0 9999px rgba(8,17,31,0.38);
        border-radius:4px; display:none; pointer-events:none;
      }
      .dim {
        position:absolute; right:0; bottom:-26px;
        padding:2px 7px; border-radius:5px;
        background:rgba(15,28,49,0.92); color:#ffffff;
        font:600 11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;
        white-space:nowrap;
      }
    `;
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    const hud = document.createElement("div");
    hud.className = "hud";
    const hudTitle = document.createElement("strong");
    hudTitle.textContent = "Drag to select an area";
    const hudHint = document.createElement("span");
    hudHint.textContent = "Esc to cancel";
    hud.append(hudTitle, hudHint);
    const box = document.createElement("div");
    box.className = "box";
    const dim = document.createElement("div");
    dim.className = "dim";
    box.appendChild(dim);
    overlay.append(hud, box);
    shadow.append(style, overlay);
    document.documentElement.appendChild(host);

    let start: { x: number; y: number } | null = null;
    const finish = (value: any) => {
      host.remove();
      window.removeEventListener("keydown", onKey, true);
      resolve(value);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };
    window.addEventListener("keydown", onKey, true);

    overlay.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      overlay.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY };
      box.style.display = "block";
      hud.style.display = "none";
      box.style.left = `${e.clientX}px`;
      box.style.top = `${e.clientY}px`;
      box.style.width = "0px";
      box.style.height = "0px";
      dim.textContent = "0 × 0";
    });
    overlay.addEventListener("pointermove", (e) => {
      if (!start) return;
      const x = Math.min(start.x, e.clientX);
      const y = Math.min(start.y, e.clientY);
      const w = Math.abs(e.clientX - start.x);
      const h = Math.abs(e.clientY - start.y);
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      dim.textContent = `${Math.round(w)} × ${Math.round(h)}`;
    });
    overlay.addEventListener("pointerup", (e) => {
      if (!start) return finish(null);
      const rect = {
        x: Math.min(start.x, e.clientX),
        y: Math.min(start.y, e.clientY),
        w: Math.abs(e.clientX - start.x),
        h: Math.abs(e.clientY - start.y),
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
      host.style.display = "none";
      requestAnimationFrame(() =>
        requestAnimationFrame(() => finish(rect.w > 4 && rect.h > 4 ? rect : null)),
      );
    });
  });
}

/** Runs inside the page: scroll metrics for full-page capture. */
export function pageMetrics() {
  return {
    height: document.documentElement.scrollHeight,
    view: window.innerHeight,
    width: window.innerWidth,
    y: window.scrollY,
    dpr: window.devicePixelRatio || 1,
  };
}

export function scrollToY(y: number) {
  window.scrollTo({ top: y, behavior: "instant" });
  return new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => r(window.scrollY), 100))),
  );
}

export async function dataUrlToBlob(url: string): Promise<Blob> {
  return (await fetch(url)).blob();
}

async function crop(
  blob: Blob,
  r: { x: number; y: number; w: number; h: number; vw: number; vh: number },
) {
  const bitmap = await createImageBitmap(blob);
  try {
    const scaleX = r.vw > 0 ? bitmap.width / r.vw : 1;
    const scaleY = r.vh > 0 ? bitmap.height / r.vh : 1;
    const sx = Math.max(0, Math.round(r.x * scaleX));
    const sy = Math.max(0, Math.round(r.y * scaleY));
    const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(r.w * scaleX)));
    const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(r.h * scaleY)));
    const canvas = new OffscreenCanvas(sw, sh);
    canvas.getContext("2d")!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    bitmap.close();
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Capture the visible area, a chosen area, or the full page (stitched, up to 16,000 px tall). */
export async function screenshot(
  tab: chrome.tabs.Tab,
  mode: "visible" | "area" | "full",
): Promise<Blob | null> {
  const tabId = tab.id!;
  const windowId = tab.windowId;
  const settings = await getCaptureSettings();

  const shoot = async () => {
    const [current] = await chrome.tabs.query({ active: true, windowId });
    if (current?.id !== tabId || current?.url !== tab.url) {
      throw new Error("The active page changed. Return to the page and try again.");
    }
    return dataUrlToBlob(await chrome.tabs.captureVisibleTab(windowId, { format: "png" }));
  };

  if (mode === "area") {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: pickArea });
    if (!result) return null;
    if (settings.captureDelayMs > 0) await wait(Math.min(settings.captureDelayMs, 3000));
    return crop(await shoot(), result as any);
  }

  if (settings.captureDelayMs > 0) await wait(Math.min(settings.captureDelayMs, 3000));
  if (mode === "visible") return shoot();

  // Full page stitched capture
  const [{ result: m }] = await chrome.scripting.executeScript({ target: { tabId }, func: pageMetrics });
  const metrics = m as ReturnType<typeof pageMetrics>;
  const original = metrics.y;
  let prepared = false;
  let canvas: OffscreenCanvas | null = null;

  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["pageframe/page.js"] });
    const prep = await chrome.tabs.sendMessage(
      tabId,
      { type: "PREPARE", hideScrollbars: settings.hideScrollbars },
      { frameId: 0 },
    );
    if (!prep?.ok) throw new Error("Could not prepare the page for capture.");
    prepared = true;

    const totalHeightCss = Math.min(metrics.height, Math.floor(16000 / Math.max(1, metrics.dpr)));
    for (let y = 0; y < totalHeightCss; y += metrics.view) {
      const [{ result: actual }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: scrollToY,
        args: [y],
      });
      await wait(Math.max(520, settings.stitchWaitMs));
      const bitmap = await createImageBitmap(await shoot());
      try {
        const scaleX = metrics.width > 0 ? bitmap.width / metrics.width : metrics.dpr;
        const scaleY = metrics.view > 0 ? bitmap.height / metrics.view : metrics.dpr;
        if (!canvas) {
          const outW = Math.max(1, Math.round(metrics.width * scaleX));
          const outH = Math.max(1, Math.min(16384, Math.round(totalHeightCss * scaleY)));
          canvas = new OffscreenCanvas(outW, outH);
        }
        canvas.getContext("2d")!.drawImage(bitmap, 0, Math.round(Number(actual) * scaleY));
      } finally {
        bitmap.close();
      }
      if (y === 0 && settings.hideFixedAfterFirst) {
        await chrome.tabs.sendMessage(tabId, { type: "HIDE_FIXED" }, { frameId: 0 });
      }
    }
  } finally {
    if (prepared) await chrome.tabs.sendMessage(tabId, { type: "RESTORE" }, { frameId: 0 }).catch(() => {});
    const current = await chrome.tabs.get(tabId).catch(() => null);
    if (current?.url === tab.url) {
      await chrome.scripting.executeScript({ target: { tabId }, func: scrollToY, args: [original] }).catch(() => {});
    }
  }
  if (!canvas) throw new Error("Nothing was captured.");
  return canvas.convertToBlob({ type: "image/png" });
}

export async function fetchImage(srcUrl: string, maxBytes = 25 * 1024 * 1024) {
  const url = new URL(srcUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Choose a web image.");
  }
  const res = await fetch(url.href, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(30000),
  });
  const mime = res.headers.get("Content-Type")?.split(";")[0] || "";
  if (!res.ok || !mime.startsWith("image/") || !res.body || Number(res.headers.get("Content-Length")) > maxBytes) {
    await res.body?.cancel();
    throw new Error("The image is unavailable or exceeds the download limit.");
  }
  const reader = res.body.getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) throw new Error("The selected images exceed the download limit.");
      parts.push(chunk.value as BlobPart);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!size) throw new Error("The image is empty.");
  return new Blob(parts, { type: mime });
}
