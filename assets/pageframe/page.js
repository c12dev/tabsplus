// Pageframe capture script for TabsPlus.
(() => {
  if (globalThis.__pageframeInstalled) return;
  globalThis.__pageframeInstalled = true;

  const original = {
    scrollX: 0,
    scrollY: 0,
      htmlOverflow: "",
      bodyOverflow: "",
      htmlBehavior: "",
      scrollbarWidth: "",
      hideStyle: null,
      fixed: [],
    };

  const api = globalThis.browser ?? globalThis.chrome;

  const KNOWN = new Set([
    "PING",
    "METRICS",
    "PREPARE",
    "SCROLL",
    "HIDE_FIXED",
    "SHOW_FIXED",
    "RESTORE",
    "COLLECT_IMAGES",
  ]);

  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!KNOWN.has(message.type)) return false;
    handle(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  });

  async function handle(message) {
    switch (message.type) {
      case "PING":
        return {
          ok: true,
          pickers: Boolean(globalThis.__pageframePickInstalled),
          pickGeneration: globalThis.__pageframePickGeneration || 0,
        };
      case "METRICS":
        return { ok: true, ...getMetrics() };
      case "PREPARE":
        rememberScroll();
        if (message.hideScrollbars) hideScrollbars();
        return { ok: true, ...getMetrics() };
      case "SCROLL":
        window.scrollTo({ left: message.x, top: message.y, behavior: "instant" });
        await nextPaint();
        return { ok: true, ...getScroll() };
      case "HIDE_FIXED":
        hideFixed();
        return { ok: true };
      case "SHOW_FIXED":
        restoreFixed();
        return { ok: true };
      case "RESTORE":
        restoreAll();
        return { ok: true };
      case "COLLECT_IMAGES":
        return { ok: true, images: collectImages(message) };
      default:
        return { ok: false, error: "Unknown message." };
    }
  }

  function getMetrics() {
    const html = document.documentElement;
    const body = document.body;
    const width = Math.max(
      html.scrollWidth,
      body?.scrollWidth ?? 0,
      html.clientWidth,
      html.offsetWidth,
    );
    const height = Math.max(
      html.scrollHeight,
      body?.scrollHeight ?? 0,
      html.clientHeight,
      html.offsetHeight,
    );
    return {
      width,
      height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
      title: document.title,
      url: location.href,
      ...getScroll(),
    };
  }

  function getScroll() {
    return { scrollX: window.scrollX, scrollY: window.scrollY };
  }

  function rememberScroll() {
    original.scrollX = window.scrollX;
    original.scrollY = window.scrollY;
    original.htmlOverflow = document.documentElement.style.overflow;
    original.bodyOverflow = document.body?.style.overflow ?? "";
    original.htmlBehavior = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = "auto";
  }

  function hideScrollbars() {
    original.scrollbarWidth = document.documentElement.style.scrollbarWidth;
    document.documentElement.style.scrollbarWidth = "none";
    if (!original.hideStyle) {
      original.hideStyle = document.createElement("style");
      original.hideStyle.setAttribute("data-pageframe-ignore", "1");
      original.hideStyle.textContent =
        "html::-webkit-scrollbar,body::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}";
      document.documentElement.append(original.hideStyle);
    }
  }

  function hideFixed() {
    if (original.fixed.length) return;
    const nodes = document.body ? document.body.querySelectorAll("*") : [];
    for (const node of nodes) {
      const style = getComputedStyle(node);
      if (style.position !== "fixed" && style.position !== "sticky") continue;
      if (node.closest("[data-pageframe-ignore], [data-pageframe-keep]") || node.querySelector("[data-pageframe-keep]")) continue;
      original.fixed.push([node, node.style.getPropertyValue("visibility"), node.style.getPropertyPriority("visibility")]);
      node.style.setProperty("visibility", "hidden", "important");
    }
  }

  function restoreFixed() {
    for (const [node, value, priority] of original.fixed) {
      if (value) node.style.setProperty("visibility", value, priority);
      else node.style.removeProperty("visibility");
    }
    original.fixed = [];
  }

  function restoreAll() {
    restoreFixed();
    document.documentElement.style.overflow = original.htmlOverflow;
    if (document.body) document.body.style.overflow = original.bodyOverflow;
    document.documentElement.style.scrollBehavior = original.htmlBehavior;
    document.documentElement.style.scrollbarWidth = original.scrollbarWidth;
    original.hideStyle?.remove();
    original.hideStyle = null;
    window.scrollTo({ left: original.scrollX, top: original.scrollY, behavior: "instant" });
  }

  function nextPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  function collectImages({ minWidth = 64, minHeight = 64, includeBackground = true } = {}) {
    const seen = new Set();
    const images = [];

    function add(url, width, height, alt, kind) {
      if (!url || url.startsWith("blob:") || url.startsWith("chrome") || url.startsWith("safari-web-extension")) {
        return;
      }
      let absolute = url;
      try {
        absolute = new URL(url, location.href).href;
      } catch {
        return;
      }
      if (seen.has(absolute)) return;
      if (absolute.startsWith("data:") && absolute.length < 80) return;
      if ((width && width < minWidth) || (height && height < minHeight)) return;
      seen.add(absolute);
      images.push({
        url: absolute,
        width: width || 0,
        height: height || 0,
        alt: alt || "",
        kind,
      });
    }

    for (const img of document.images) {
      const src = img.currentSrc || img.src;
      add(src, img.naturalWidth, img.naturalHeight, img.alt, "img");
      for (const candidate of parseSrcset(img.getAttribute("srcset"))) {
        add(candidate, img.naturalWidth, img.naturalHeight, img.alt, "srcset");
      }
    }

    for (const source of document.querySelectorAll("source[srcset], source[src]")) {
      add(source.src, 0, 0, "", "source");
      for (const candidate of parseSrcset(source.getAttribute("srcset"))) {
        add(candidate, 0, 0, "", "srcset");
      }
    }

    for (const meta of document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')) {
      add(meta.content, 0, 0, meta.getAttribute("property") || meta.name, "meta");
    }

    for (const video of document.querySelectorAll("video[poster]")) {
      add(video.poster, video.videoWidth, video.videoHeight, "poster", "poster");
    }

    if (includeBackground) {
      const nodes = document.body ? document.body.querySelectorAll("*") : [];
      const limit = Math.min(nodes.length, 2500);
      for (let i = 0; i < limit; i += 1) {
        const background = getComputedStyle(nodes[i]).backgroundImage;
        for (const url of parseCssUrls(background)) {
          add(url, 0, 0, "", "background");
        }
      }
    }

    return images;
  }

  function parseSrcset(value) {
    if (!value) return [];
    return value
      .split(",")
      .map((part) => part.trim().split(/\s+/)[0])
      .filter(Boolean);
  }

  function parseCssUrls(value) {
    if (!value || value === "none") return [];
    const out = [];
    const pattern = /url\((['"]?)(.*?)\1\)/g;
    let match = pattern.exec(value);
    while (match) {
      if (match[2]) out.push(match[2]);
      match = pattern.exec(value);
    }
    return out;
  }
})();
