import { fetchImage, screenshot } from "./capture";
import { getCaptureSettings, SCREENSHOT_ACTIONS, type ScreenshotAction } from "./capture-settings";
import { stageCapture } from "./capture-store";
import {
  acceptContainerPick,
  captureContainer,
  inspectPageImages,
  startContainerPick,
  type PageImageJob,
} from "./pageframe";
import {
  ensureWranglerAlarm,
  getWranglerBadgeInfo,
  handleWranglerCommand,
  handleWranglerMessage,
  initTabWrangler,
} from "./tab-wrangler-bg";
import { resolveWallpaperUrlInBackground } from "./wallpaper-url-bg";
import { createNewSticky, getStickyById } from "./stickies/stickies-store";

let chain = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = chain.then(fn);
  chain = next.then(
    () => {},
    () => {},
  );
  return next;
};

let captureBadgeActive = false;
let captureBadgeTimer: ReturnType<typeof setTimeout> | null = null;

async function syncActionBadge() {
  if (captureBadgeActive) return;
  const info = await getWranglerBadgeInfo().catch(() => null);
  if (info) {
    await chrome.action.setBadgeText({ text: info.text });
    await chrome.action.setBadgeBackgroundColor({ color: info.color });
    await chrome.action.setTitle({ title: info.title }).catch(() => {});
  } else {
    await chrome.action.setBadgeText({ text: "" });
  }
}

function notifyBadge(text: string) {
  if (captureBadgeTimer) {
    clearTimeout(captureBadgeTimer);
    captureBadgeTimer = null;
  }
  if (!text) {
    captureBadgeActive = false;
    void syncActionBadge();
    return;
  }
  captureBadgeActive = true;
  void chrome.action.setBadgeText({ text });
  captureBadgeTimer = setTimeout(() => {
    captureBadgeActive = false;
    captureBadgeTimer = null;
    void syncActionBadge();
  }, 2500);
}

async function openSaveLinkPrompt(link: { url: string; title?: string }) {
  if (!link.url || !/^https?:\/\//i.test(link.url)) {
    throw new Error("Open a regular web page to save a Quick Link.");
  }
  const key = `saveLink:${crypto.randomUUID()}`;
  await chrome.storage.session.set({
    [key]: { url: link.url, title: (link.title || "").trim() },
  });
  const url = chrome.runtime.getURL(`save-link.html?${new URLSearchParams({ key })}`);
  try {
    await chrome.windows.create({
      url,
      type: "popup",
      width: 440,
      height: 460,
      focused: true,
    });
  } catch {
    await chrome.tabs.create({ url });
  }
}

async function openStickyWindow(noteId: string) {
  const targetUrl = chrome.runtime.getURL(`sticky.html?${new URLSearchParams({ id: noteId })}`);
  // Check if this sticky is already popped out and focus it instead of opening a duplicate
  const allWindows = await chrome.windows.getAll({ populate: true }).catch(() => []);
  for (const win of allWindows) {
    const match = win.tabs?.find((tab) => tab.url === targetUrl);
    if (match && win.id !== undefined) {
      await chrome.windows.update(win.id, { focused: true });
      return { focused: true, windowId: win.id };
    }
  }

  const note = await getStickyById(noteId).catch(() => null);
  const width = note?.windowBounds?.width ?? 340;
  const height = note?.collapsed ? 76 : note?.windowBounds?.height ?? 380;
  const createOpts: chrome.windows.CreateData = {
    url: targetUrl,
    type: "popup",
    width,
    height,
    focused: true,
  };
  if (note?.windowBounds?.left !== undefined && note?.windowBounds?.top !== undefined) {
    createOpts.left = note.windowBounds.left;
    createOpts.top = note.windowBounds.top;
  }
  const created = await chrome.windows.create(createOpts);
  return { opened: true, windowId: created?.id };
}

async function openBlobInCanvas(blob: Blob, title: string) {
  const capture = await stageCapture({ blob, title });
  const url = chrome.runtime.getURL(`canvas.html?${new URLSearchParams({ capture })}`);
  await chrome.tabs.create({ url });
  return { openedInCanvas: true, capture };
}

async function finishCapturedBlob(
  tab: chrome.tabs.Tab,
  blob: Blob,
  prefix: string,
  action: ScreenshotAction,
  preview = false,
) {
  const title = `${prefix} ${tab.title || "a page"}`;
  if (action === "clipboard" || action === "folder") {
    if (preview) {
      const capture = await stageCapture({ blob, title, action });
      await chrome.tabs.create({
        url: chrome.runtime.getURL(`display.html?${new URLSearchParams({ capture })}`),
      });
      return { preview: true };
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    const stem = (tab.title || "")
      .replace(/[^a-z0-9_-]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    return {
      action,
      dataUrl: `data:image/png;base64,${btoa(binary)}`,
      name: `${stem || "screenshot"}.png`,
    };
  }
  return openBlobInCanvas(blob, title);
}

async function openImageUrlInCanvas(srcUrl: string) {
  const blob = await fetchImage(srcUrl);
  const name = (new URL(srcUrl).pathname.split("/").pop() || "image").slice(0, 80);
  return openBlobInCanvas(blob, name);
}

async function openImagePermissionPromptInCanvas(srcUrl: string) {
  const parsed = new URL(srcUrl);
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("Choose a web image.");
  }
  const key = `pendingImage:${crypto.randomUUID()}`;
  await chrome.storage.session.set({
    [key]: { url: parsed.href, deadline: Date.now() + 10 * 60 * 1000 },
  });
  const url = chrome.runtime.getURL(`canvas.html?${new URLSearchParams({ importImage: key })}`);
  await chrome.tabs.create({ url });
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || typeof message !== "object") return;
  if (message.type === "CONTAINER_CAPTURED" || message.type === "PICK_CANCELLED") {
    void (async () => {
      const tab = await serial(() => acceptContainerPick(sender));
      if (!tab || message.type === "PICK_CANCELLED") return {};
      const blob = await captureContainer(tab);
      const { screenshotAction } = await getCaptureSettings();
      await finishCapturedBlob(tab, blob, "Container on", screenshotAction, true);
      notifyBadge("OK");
      return {};
    })().then(
      (result) => reply({ ok: true, result }),
      (cause) =>
        reply({
          ok: false,
          error: cause instanceof Error ? cause.message : "Could not capture that container.",
        }),
    );
    return true;
  }

  if (
    sender.id !== chrome.runtime.id ||
    !sender.url?.startsWith(chrome.runtime.getURL(""))
  ) {
    return;
  }

  void (async () => {
    const wrangler = await handleWranglerMessage(message);
    if (wrangler.handled) return wrangler.result;

    switch (message.type) {
      case "wallpaper.resolveUrl":
        return resolveWallpaperUrlInBackground(message.url);

      case "capture.screenshot": {
        if (!["visible", "area", "full"].includes(message.mode)) {
          throw new Error("Unknown screenshot mode.");
        }
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab) throw new Error("Open a web page first.");
        const blob = await screenshot(tab, message.mode);
        if (!blob) return { cancelled: true };
        const action =
          typeof message.action === "string" && Object.hasOwn(SCREENSHOT_ACTIONS, message.action)
            ? (message.action as ScreenshotAction)
            : (await getCaptureSettings()).screenshotAction;
        return finishCapturedBlob(tab, blob, "Screenshot of", action, message.preview === true);
      }

      case "capture.pickContainer": {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab) throw new Error("Open a web page first.");
        await startContainerPick(tab);
        return {};
      }

      case "capture.pageImages": {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab) throw new Error("Open a web page first.");
        return { count: await inspectPageImages(tab) };
      }

      case "capture.openPageImageInCanvas": {
        if (typeof message.key !== "string" || !message.key.startsWith("pageImages:")) {
          throw new Error("Missing page image selection.");
        }
        const job = (await chrome.storage.session.get(message.key))[message.key] as PageImageJob | undefined;
        if (!job || job.deadline < Date.now() || !job.images.some((entry) => entry.url === message.url)) {
          throw new Error("Open the source page and find its images again.");
        }
        return openImageUrlInCanvas(message.url);
      }

      case "quickLinks.promptSave": {
        const url = typeof message.url === "string" ? message.url : "";
        const title = typeof message.title === "string" ? message.title : "";
        await openSaveLinkPrompt({ url, title });
        return { opened: true };
      }

      case "stickies.popout": {
        const noteId = typeof message.noteId === "string" ? message.noteId.trim() : "";
        if (!noteId) throw new Error("Missing sticky note ID.");
        return openStickyWindow(noteId);
      }

      case "stickies.changed": {
        return { synced: true };
      }

      default:
        throw new Error("Unknown extension action.");
    }
  })().then(
    (result) => reply({ ok: true, result }),
    (cause) =>
      reply({
        ok: false,
        error: cause instanceof Error ? cause.message : "Action failed.",
      }),
  );
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  void ensureWranglerAlarm();
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "tabsplus-save-page",
      title: "Save page to Quick Links",
      contexts: ["page"],
      documentUrlPatterns: ["http://*/*", "https://*/*"],
    });
    chrome.contextMenus.create({
      id: "tabsplus-save-link",
      title: "Save link to Quick Links",
      contexts: ["link"],
      targetUrlPatterns: ["http://*/*", "https://*/*"],
    });
    chrome.contextMenus.create({
      id: "tabsplus-edit-image",
      title: "Edit image in TabsPlus Canvas",
      contexts: ["image"],
      targetUrlPatterns: ["http://*/*", "https://*/*"],
    });
    chrome.contextMenus.create({
      id: "tabsplus-screenshot-area",
      title: "Screenshot area to TabsPlus Canvas",
      contexts: ["page", "selection", "image", "link"],
      documentUrlPatterns: ["http://*/*", "https://*/*"],
    });
    chrome.contextMenus.create({
      id: "tabsplus-save-sticky",
      title: "Save selection to Sticky",
      contexts: ["selection"],
      documentUrlPatterns: ["http://*/*", "https://*/*"],
    });
  });
});

chrome.commands.onCommand.addListener((command, tab) => {
  // Handle sidePanel.open synchronously to preserve the user gesture in MV3.
  if (command === "open-tabsplus") {
    if (tab?.windowId !== undefined) {
      void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
    return;
  }

  void handleWranglerCommand(command, tab).then((handled) => {
    if (handled) return;
    if (command === "save-quick-link" && tab?.url) {
      void openSaveLinkPrompt({ url: tab.url, title: tab.title }).catch(() => notifyBadge("!"));
      return;
    }
    if (command === "new-sticky") {
      void (async () => {
        const created = await createNewSticky();
        await openStickyWindow(created.id);
      })().catch(() => notifyBadge("!"));
      return;
    }
    if (command === "annotate-area" && tab?.id !== undefined) {
      void (async () => {
        const blob = await screenshot(tab, "area");
        if (!blob) return;
        await finishCapturedBlob(tab, blob, "Screenshot of", "canvas");
        notifyBadge("OK");
      })().catch(() => notifyBadge("!"));
    }
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void (async () => {
    if (info.menuItemId === "tabsplus-save-page" && tab?.url) {
      await openSaveLinkPrompt({ url: tab.url, title: tab.title });
      return;
    }
    if (info.menuItemId === "tabsplus-save-link" && info.linkUrl) {
      await openSaveLinkPrompt({
        url: info.linkUrl,
        title: info.selectionText?.trim() || "",
      });
      return;
    }
    if (info.menuItemId === "tabsplus-edit-image" && info.srcUrl) {
      try {
        await openImageUrlInCanvas(info.srcUrl);
        notifyBadge("OK");
      } catch {
        await openImagePermissionPromptInCanvas(info.srcUrl);
      }
      return;
    }
    if (info.menuItemId === "tabsplus-save-sticky" && info.selectionText?.trim()) {
      const created = await createNewSticky({
        title: tab?.title ? tab.title.slice(0, 80) : "",
        text: info.selectionText.trim(),
      });
      await openStickyWindow(created.id);
      notifyBadge("OK");
      return;
    }
    if (info.menuItemId === "tabsplus-screenshot-area" && tab) {
      const blob = await screenshot(tab, "area");
      if (blob) {
        await finishCapturedBlob(tab, blob, "Screenshot of", "canvas");
        notifyBadge("OK");
      }
    }
  })().catch(() => {
    notifyBadge("!");
  });
});

chrome.runtime.onStartup.addListener(() => {
  void ensureWranglerAlarm();
});

initTabWrangler(() => void syncActionBadge());
