/**
 * Document Picture-in-Picture ("Always on Top") helper for Stickies.
 * Copies active extension stylesheets (including bundled Google Fonts) into the PiP document.
 */

interface DocumentPiP {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  window?: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPiP;
  }
}

export function supportsDocumentPiP(): boolean {
  return (
    typeof window !== "undefined" &&
    "documentPictureInPicture" in window &&
    typeof window.documentPictureInPicture?.requestWindow === "function"
  );
}

export async function openStickyPiPWindow(options: {
  width?: number;
  height?: number;
  title?: string;
}): Promise<Window> {
  if (!supportsDocumentPiP()) {
    throw new Error("Always-on-top Picture-in-Picture is not supported in this browser window.");
  }

  const pipWin = await window.documentPictureInPicture!.requestWindow({
    width: options.width ?? 340,
    height: options.height ?? 380,
  });

  pipWin.document.title = options.title || "Sticky — TabsPlus";

  // Mirror root theme attributes
  for (const attr of ["data-theme-mode", "data-palette"]) {
    const val = document.documentElement.getAttribute(attr);
    if (val) pipWin.document.documentElement.setAttribute(attr, val);
  }

  // Copy all stylesheets (including bundled @fontsource/* @font-face rules & stickies CSS)
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (sheet.href) {
        const link = pipWin.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        pipWin.document.head.appendChild(link);
      } else if (sheet.cssRules) {
        const style = pipWin.document.createElement("style");
        style.textContent = Array.from(sheet.cssRules)
          .map((rule) => rule.cssText)
          .join("\n");
        pipWin.document.head.appendChild(style);
      }
    } catch {
      // Fallback: copy link element directly if cssRules cannot be read
      if (sheet.href) {
        const link = pipWin.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        pipWin.document.head.appendChild(link);
      }
    }
  }

  pipWin.document.body.className = "st-popout-body";
  return pipWin;
}
