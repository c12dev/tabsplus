// Pageframe container picker script for TabsPlus.
(() => {
  const PICK_GENERATION = 4;
  if (globalThis.__pageframePickGeneration === PICK_GENERATION) return;
  if (globalThis.__pageframePickListener) {
    const prev = globalThis.browser ?? globalThis.chrome;
    prev.runtime.onMessage.removeListener(globalThis.__pageframePickListener);
  }
  globalThis.__pageframePickInstalled = true;
  globalThis.__pageframePickGeneration = PICK_GENERATION;

  const api = globalThis.browser ?? globalThis.chrome;
  const SKIP = new Set([
    "HTML",
    "BODY",
    "SCRIPT",
    "STYLE",
    "LINK",
    "META",
    "NOSCRIPT",
    "TEMPLATE",
    "HEAD",
    "BR",
    "WBR",
  ]);
  const SEMANTIC = new Set([
    "ARTICLE",
    "MAIN",
    "SECTION",
    "ASIDE",
    "NAV",
    "HEADER",
    "FOOTER",
    "FORM",
    "DIALOG",
    "TABLE",
    "UL",
    "OL",
    "FIGURE",
    "FIELDSET",
    "DETAILS",
  ]);
  const LEAFISH = new Set(["SPAN", "I", "B", "EM", "STRONG", "SVG", "PATH", "SMALL", "LABEL", "A"]);
  const OWN = new Set([
    "START_AREA_PICK",
    "START_CONTAINER_PICK",
    "CANCEL_PICK",
    "ELEMENT_METRICS",
    "ELEMENT_VIEWPORT_RECT",
    "SCROLL_ELEMENT",
    "SCROLL_ELEMENT_INTO_VIEW",
    "REVEAL_ELEMENT_OFFSET",
    "EXPAND_ELEMENT",
    "HIDE_PICKER",
    "MAKE_AREA_TARGET",
  ]);

  let session = null;
  let picked = null;
  let scrollTarget = null;
  const elementScroll = new Map();
  let areaMarker = null;
  let didExpand = false;
  let expandedStyleAttr = null;

  function onMessage(message, _sender, sendResponse) {
    if (message.type === "RESTORE") {
      restorePickedScroll();
      teardown(false);
      return false;
    }
    if (!OWN.has(message.type)) return false;
    handle(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  globalThis.__pageframePickListener = onMessage;
  api.runtime.onMessage.addListener(onMessage);

  async function handle(message) {
    switch (message.type) {
      case "START_AREA_PICK":
        startArea(message.intent || "image");
        return { ok: true };
      case "START_CONTAINER_PICK":
        startContainer(message.intent || "image", message.extent || null);
        return { ok: true };
      case "CANCEL_PICK":
        teardown(true);
        return { ok: true };
      case "HIDE_PICKER":
        hideOverlay();
        return { ok: true };
      case "MAKE_AREA_TARGET":
        return makeAreaTarget(message.rect);
      case "ELEMENT_METRICS":
        return { ok: true, ...elementMetrics() };
      case "ELEMENT_VIEWPORT_RECT":
        return { ok: true, ...elementViewportRect() };
      case "SCROLL_ELEMENT":
        if (!picked) throw new Error("No container is selected.");
        captureNode().scrollTo({ left: message.x, top: message.y, behavior: "instant" });
        await nextPaint();
        return { ok: true, ...elementViewportRect() };
      case "SCROLL_ELEMENT_INTO_VIEW":
        if (!picked) throw new Error("No container is selected.");
        captureNode().scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        await nextPaint();
        return { ok: true, ...elementViewportRect() };
      case "REVEAL_ELEMENT_OFFSET":
        return revealElementOffset(message.x || 0, message.y || 0);
      case "EXPAND_ELEMENT":
        return expandPicked();
      default:
        return { ok: false, error: "Unknown picker message." };
    }
  }

  function startArea(intent) {
    teardown(false);
    session = createSession("area", intent);
    const { shadow } = session;
    const surface = el("div", "surface");
    const shade = el("div", "shade");
    const box = el("div", "marquee hidden");
    const size = el("div", "size");
    box.append(size);
    surface.append(shade, box);
    session.host.style.pointerEvents = "auto";
    session.hud = renderHud(
      intent === "record" ? "Drag an area to record" : "Drag an area to capture",
      "Esc cancels",
    );
    shadow.append(session.hud, surface);
    session.nodes = { surface, shade, box, size };

    let origin = null;
    surface.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      surface.setPointerCapture(event.pointerId);
      origin = { x: event.clientX, y: event.clientY };
      session.rect = null;
      paintMarquee(origin, origin);
    });
    surface.addEventListener("pointermove", (event) => {
      if (!origin) return;
      paintMarquee(origin, { x: event.clientX, y: event.clientY });
    });
    surface.addEventListener("pointerup", (event) => {
      if (!origin) return;
      const next = normalizeRect(origin, { x: event.clientX, y: event.clientY });
      origin = null;
      if (next.width < 8 || next.height < 8) {
        session.rect = null;
        box.classList.add("hidden");
        return;
      }
      session.rect = next;
      finishArea();
    });
    bindSessionKeys();
  }

  function startContainer(intent, extent) {
    teardown(false);
    session = createSession("container", intent, extent);
    const ring = el("div", "ring hidden");
    const label = el("div", "label");
    ring.append(label);
    const copy = containerHudCopy(intent, extent);
    session.hud = renderHud(copy.title, copy.hint);
    session.shadow.append(session.hud, ring);
    session.nodes = { ring, label };
    session.chain = [];
    session.index = 0;
    session.locked = false;
    if (intent === "image") {
      const smaller = pickerButton("Smaller", () => resizeSelection(-1));
      const larger = pickerButton("Larger", () => resizeSelection(1));
      const capture = pickerButton("Capture container", () => {
        picked = session.chain[session.index];
        if (!picked) return;
        rememberElementScroll();
        finishContainer();
      }, "choice");
      smaller.disabled = larger.disabled = capture.disabled = true;
      session.controls = { smaller, larger, capture };
      const cancel = session.hud.querySelector(".cancel");
      session.hud.insertBefore(smaller, cancel);
      session.hud.insertBefore(larger, cancel);
      session.hud.insertBefore(capture, cancel);
    }

    const onMove = (event) => {
      if (event.target?.closest?.("[data-pageframe-ignore]")) return;
      if (!session?.locked) refreshChain(event.clientX, event.clientY);
    };
    const onScroll = () => { if (session?.chain?.length) paintRing(); };
    const onClick = (event) => {
      if (event.button !== 0) return;
      if (event.target?.closest?.("[data-pageframe-ignore]")) return;
      if (!session) return;
      if (session.locked || !session.chain.length) refreshChain(event.clientX, event.clientY);
      if (!session.chain[session.index]) return;
      event.preventDefault();
      event.stopPropagation();
      if (session.intent === "image") {
        session.locked = true;
        session.hud.querySelector("strong").textContent = "Container selected";
        paintRing();
      } else {
        picked = session.chain[session.index];
        rememberElementScroll();
        finishContainer();
      }
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("click", onClick, true);
    session.cleanups.push(() => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("click", onClick, true);
    });
    bindSessionKeys();
  }

  function createSession(mode, intent, extent = null) {
    const host = document.createElement("div");
    host.setAttribute("data-pageframe-ignore", "1");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = pickerCss();
    shadow.append(style);
    document.documentElement.append(host);
    return {
      mode,
      intent,
      extent: extent === "viewport" || extent === "full" ? extent : null,
      host,
      shadow,
      hud: null,
      nodes: {},
      rect: null,
      chain: [],
      index: 0,
      cleanups: [],
    };
  }

  function containerHudCopy(intent) {
    if (intent === "clip") return { title: "Select content to save", hint: "Click to save · Esc to cancel" };
    if (intent === "record") return { title: "Select a container to record", hint: "Click to record · Esc to cancel" };
    return { title: "Select a container", hint: "Includes off-screen content" };
  }

  function pickerButton(text, action, className = "resize") {
    const button = el("button", className);
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      action();
    });
    return button;
  }

  function resizeSelection(direction) {
    if (!session?.chain.length) return;
    session.index = clamp(session.index + direction, 0, session.chain.length - 1);
    session.locked = true;
    session.hud.querySelector("strong").textContent = "Container selected";
    paintRing();
  }

  function renderHud(title, hint) {
    const hud = el("div", "hud");
    hud.setAttribute("role", "toolbar");
    hud.setAttribute("aria-label", "TabsPlus screenshot");
    hud.innerHTML = `<strong>${title}</strong><span>${hint}</span>`;
    const cancel = el("button", "cancel");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", (event) => {
      event.preventDefault();
      teardown(true);
    });
    hud.append(cancel);
    return hud;
  }

  function bindSessionKeys() {
    const onKey = (event) => {
      if (!session) return;
      if (event.key === "Escape") {
        event.preventDefault();
        teardown(true);
        return;
      }
      if (session.mode !== "container" || !session.chain.length) return;
      if (event.key === "Enter" && session.intent === "image" && !event.target?.closest?.("[data-pageframe-ignore]")) {
        event.preventDefault();
        session.controls.capture.click();
        return;
      }
      if (event.key === "ArrowUp" || event.key === "]") {
        event.preventDefault();
        resizeSelection(1);
      }
      if (event.key === "ArrowDown" || event.key === "[") {
        event.preventDefault();
        resizeSelection(-1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    session.cleanups.push(() => window.removeEventListener("keydown", onKey, true));
  }

  function paintMarquee(a, b) {
    const rect = normalizeRect(a, b);
    const { box, size, shade } = session.nodes;
    box.classList.toggle("hidden", rect.width < 2 || rect.height < 2);
    box.style.left = `${rect.x}px`;
    box.style.top = `${rect.y}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    size.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    shade.style.background = `
      linear-gradient(#0006, #0006) 0 0 / 100% ${Math.max(0, rect.y)}px no-repeat,
      linear-gradient(#0006, #0006) 0 ${rect.y + rect.height}px / 100% 100% no-repeat,
      linear-gradient(#0006, #0006) 0 ${rect.y}px / ${Math.max(0, rect.x)}px ${rect.height}px no-repeat,
      linear-gradient(#0006, #0006) ${rect.x + rect.width}px ${rect.y}px / 100% ${rect.height}px no-repeat
    `;
    session.rect = rect;
  }

  function refreshChain(x, y) {
    const chain = ancestorsFromPoint(x, y);
    const previous = session.chain[0] === chain[0] ? session.chain[session.index] : null;
    session.chain = chain;
    if (!chain.length) {
      session.index = 0;
      session.nodes.ring.classList.add("hidden");
      if (session.controls) Object.values(session.controls).forEach(button => { button.disabled = true; });
      return;
    }
    const preferred = previous || defaultContainer(chain);
    session.index = Math.max(0, chain.indexOf(preferred));
    paintRing();
  }

  function paintRing() {
    const node = session?.chain?.[session.index];
    const { ring, label } = session.nodes;
    if (!node) {
      ring.classList.add("hidden");
      return;
    }
    const rect = node.getBoundingClientRect();
    ring.classList.remove("hidden");
    ring.style.left = `${rect.left}px`;
    ring.style.top = `${rect.top}px`;
    ring.style.width = `${rect.width}px`;
    ring.style.height = `${rect.height}px`;
    label.textContent = `${describe(node)} · ${Math.round(Math.max(rect.width,node.scrollWidth))} × ${Math.round(Math.max(rect.height,node.scrollHeight))}`;
    label.style.top = `${Math.max(0, -rect.top) + 4}px`;
    label.style.left = `${Math.max(0, -rect.left) + 4}px`;
    if (session.controls) {
      session.controls.smaller.disabled = session.index === 0;
      session.controls.larger.disabled = session.index === session.chain.length - 1;
      session.controls.capture.disabled = false;
    }
  }

  function ancestorsFromPoint(x, y) {
    const start = document.elementFromPoint(x, y);
    const chain = [];
    let node = start;
    while (node && node !== document.documentElement) {
      if (isCandidate(node)) chain.push(node);
      node = node.parentElement;
    }
    return chain;
  }

  function isCandidate(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.closest("[data-pageframe-ignore]")) return false;
    if (SKIP.has(node.tagName)) return false;
    const rect = node.getBoundingClientRect();
    return rect.width >= 24 && rect.height >= 16;
  }

  function defaultContainer(chain) {
    if (!chain.length) return null;
    let best = chain[0];
    let bestScore = score(best);
    for (const node of chain) {
      const value = score(node);
      if (value > bestScore) {
        best = node;
        bestScore = value;
      }
    }
    if (LEAFISH.has(best.tagName) && chain[1]) return chain[1];
    return best;
  }

  function score(node) {
    const rect = node.getBoundingClientRect();
    const area = rect.width * rect.height;
    const view = Math.max(1, window.innerWidth * window.innerHeight);
    let value = 0;
    if (SEMANTIC.has(node.tagName)) value += 8;
    const role = node.getAttribute("role");
    if (role && ["dialog", "main", "article", "region", "list", "form", "complementary"].includes(role)) {
      value += 8;
    }
    const style = getComputedStyle(node);
    if (style.backgroundImage !== "none") value += 3;
    if (style.backgroundColor && style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent") {
      value += 3;
    }
    if (Number.parseFloat(style.borderTopWidth) > 0 || Number.parseFloat(style.borderRadius) > 0) value += 2;
    if (style.boxShadow !== "none") value += 3;
    if (/(auto|scroll|overlay)/.test(`${style.overflow} ${style.overflowY} ${style.overflowX}`)) value += 4;
    if (node.scrollHeight > node.clientHeight + 20) value += 3;
    if (area > view * 0.92 && !SEMANTIC.has(node.tagName)) value -= 6;
    if (area > view * 0.98) value -= 8;
    if (area > 20000) value += 2;
    if (LEAFISH.has(node.tagName)) value -= 5;
    if (style.display === "inline") value -= 4;
    return value;
  }

  function describe(node) {
    const names = { ARTICLE:"Article", MAIN:"Main content", SECTION:"Section", TABLE:"Table", UL:"List", OL:"List", FIGURE:"Figure", NAV:"Navigation", ASIDE:"Sidebar", FORM:"Form", IMG:"Image" };
    return names[node.tagName] || "Container";
  }

  async function finishArea() {
    const rect = session?.rect;
    const intent = session?.intent || "image";
    if (!rect) return;
    dropOverlay();
    await nextPaint();
    try {
      const response = await api.runtime.sendMessage({
        type: "AREA_CAPTURED",
        intent,
        rect,
        viewport: viewportMeta(),
      });
      if (response?.ok === false && response.error) throw new Error(response.error);
    } catch (error) {
      flashError(error.message || "Could not capture that area.");
    }
  }

  async function finishContainer() {
    const intent = session?.intent || "image";
    const extent = session?.extent === "viewport" ? "viewport" : "full";
    const rect = intent === "clip" && picked
      ? (() => { const box = picked.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; })()
      : elementViewportRect();
    const snapshot = intent === "clip" ? globalThis.NifflContainerExtractor?.extract(picked) : null;
    dropOverlay();
    await nextPaint();
    const payload = {
      type: intent === "clip" ? "CLIP_CONTAINER_CAPTURED" : "CONTAINER_CAPTURED",
      intent,
      extent,
      rect,
      viewport: viewportMeta(),
      label: picked ? describe(picked) : "container",
      ...(intent === "clip" ? { snapshot } : {}),
    };
    if (intent === "record" && globalThis.CropTarget?.fromElement && picked) {
      try {
        payload.cropTarget = await CropTarget.fromElement(picked);
      } catch {
        // Region Capture is optional
      }
    }
    try {
      const response = await api.runtime.sendMessage(payload);
      if (response?.ok === false && response.error) throw new Error(response.error);
    } catch (error) {
      if (payload.cropTarget) {
        delete payload.cropTarget;
        try {
          const retry = await api.runtime.sendMessage(payload);
          if (retry?.ok === false && retry.error) throw new Error(retry.error);
          return;
        } catch (retryError) {
          flashError(retryError.message || "Could not capture that block.");
          return;
        }
      }
      flashError(error.message || "Could not capture that block.");
    }
  }

  async function makeAreaTarget(rect) {
    areaMarker?.remove();
    const marker = document.createElement("div");
    marker.setAttribute("data-pageframe-ignore", "1");
    marker.style.cssText = `position:fixed;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px;pointer-events:none;z-index:0;opacity:0;`;
    document.documentElement.append(marker);
    areaMarker = marker;
    let cropTarget = null;
    if (globalThis.CropTarget?.fromElement) {
      try {
        cropTarget = await CropTarget.fromElement(marker);
      } catch {
        cropTarget = null;
      }
    }
    return { ok: true, cropTarget, rect, viewport: viewportMeta() };
  }

  function elementMetrics() {
    if (!picked) throw new Error("No container is selected.");
    scrollTarget = resolveScrollTarget(picked);
    rememberScrollNode(scrollTarget);
    const node = captureNode();
    const rect = node.getBoundingClientRect();
    const pickedRect = picked.getBoundingClientRect();
    const canScrollX = isScrollable(node, "x");
    const canScrollY = isScrollable(node, "y");
    const overflowScroll = canScrollX || canScrollY;
    const width = overflowScroll ? node.scrollWidth : Math.max(rect.width, node.scrollWidth);
    const height = overflowScroll ? node.scrollHeight : Math.max(rect.height, node.scrollHeight);
    const clipped =
      !overflowScroll &&
      (picked.scrollHeight > pickedRect.height + 2 || picked.scrollWidth > pickedRect.width + 2);
    return {
      ...viewportMeta(),
      documentX: rect.left + window.scrollX,
      documentY: rect.top + window.scrollY,
      width,
      height,
      clientWidth: overflowScroll ? node.clientWidth : rect.width,
      clientHeight: overflowScroll ? node.clientHeight : rect.height,
      overflowScroll,
      clipped,
      extendsPastViewport:
        rect.bottom > window.innerHeight + 1 ||
        rect.right > window.innerWidth + 1 ||
        rect.top < -1 ||
        rect.left < -1,
      title: document.title,
      url: location.href,
      label: describe(picked),
    };
  }

  function elementViewportRect() {
    if (!picked) throw new Error("No container is selected.");
    const node = captureNode();
    const box = node.getBoundingClientRect();
    const scrollable = isScrollable(node);
    const rect = scrollable
      ? { x: box.x + node.clientLeft, y: box.y + node.clientTop, width: node.clientWidth, height: node.clientHeight }
      : { x: box.x, y: box.y, width: box.width, height: box.height };
    let left = Math.max(0, rect.x), top = Math.max(0, rect.y);
    let right = Math.min(innerWidth, rect.x + rect.width), bottom = Math.min(innerHeight, rect.y + rect.height);
    for (let parent = node.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const style = getComputedStyle(parent), bounds = parent.getBoundingClientRect();
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
        left = Math.max(left, bounds.left + parent.clientLeft);
        right = Math.min(right, bounds.left + parent.clientLeft + parent.clientWidth);
      }
      if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
        top = Math.max(top, bounds.top + parent.clientTop);
        bottom = Math.min(bottom, bounds.top + parent.clientTop + parent.clientHeight);
      }
    }
    return { ...rect, scrollLeft: node.scrollLeft, scrollTop: node.scrollTop,
      visible: { x:left, y:top, width:Math.max(0,right-left), height:Math.max(0,bottom-top) } };
  }

  function captureNode() {
    return scrollTarget || picked;
  }

  function resolveScrollTarget(node) {
    if (isScrollable(node)) return node;
    const rect = node.getBoundingClientRect();
    const tall = rect.height > window.innerHeight + 2 || rect.width > window.innerWidth + 2;
    const contentTall = node.scrollHeight > rect.height + 20 || node.scrollWidth > rect.width + 20;
    if (tall || contentTall) return node;
    return findInnerScrollport(node) || node;
  }

  function findInnerScrollport(root) {
    let best = null;
    let bestExtra = 0;
    const rootArea = Math.max(1, root.getBoundingClientRect().width * root.getBoundingClientRect().height);
    const visit = (node, depth) => {
      if (!node || depth > 6) return;
      for (const child of node.children) {
        if (child.nodeType !== 1 || child.hasAttribute("data-pageframe-ignore")) continue;
        if (isScrollable(child)) {
          const extra =
            Math.max(0, child.scrollWidth - child.clientWidth) + Math.max(0, child.scrollHeight - child.clientHeight);
          const cr = child.getBoundingClientRect();
          if (extra > 40 && (cr.width * cr.height) / rootArea > 0.4 && extra > bestExtra) {
            best = child;
            bestExtra = extra;
          }
        }
        visit(child, depth + 1);
      }
    };
    visit(root, 0);
    return best;
  }

  function isScrollable(node, axis) {
    if (!node || node.nodeType !== 1) return false;
    const style = getComputedStyle(node);
    const overflow = `${style.overflow} ${style.overflowX} ${style.overflowY}`;
    if (!/(auto|scroll|overlay)/.test(overflow)) return false;
    if (axis === "x") return node.scrollWidth > node.clientWidth + 2;
    if (axis === "y") return node.scrollHeight > node.clientHeight + 2;
    return node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + 2;
  }

  async function revealElementOffset(ox, oy) {
    if (!picked) throw new Error("No container is selected.");
    const node = captureNode();
    const probe = document.createElement("div");
    probe.setAttribute("data-pageframe-ignore", "1");
    probe.style.cssText = `position:absolute;left:${Math.max(0, ox)}px;top:${Math.max(0, oy)}px;width:1px;height:1px;pointer-events:none;opacity:0;`;
    const changedPosition = getComputedStyle(node).position === "static";
    const position = node.style.getPropertyValue("position"), priority = node.style.getPropertyPriority("position");
    if (changedPosition) node.style.setProperty("position", "relative", "important");
    try {
      node.append(probe);
      probe.scrollIntoView({ block: "start", inline: "start", behavior: "instant" });
      await nextPaint();
      return { ok: true, ...elementViewportRect() };
    } finally {
      probe.remove();
      if (changedPosition) {
        if (position) node.style.setProperty("position", position, priority);
        else node.style.removeProperty("position");
      }
    }
  }

  function expandPicked() {
    if (!picked) throw new Error("No container is selected.");
    if (!didExpand) {
      expandedStyleAttr = picked.getAttribute("style");
      didExpand = true;
      const box = picked.getBoundingClientRect();
      const height = Math.max(picked.scrollHeight, box.height);
      const width = Math.max(picked.scrollWidth, box.width);
      picked.style.setProperty("overflow", "visible", "important");
      picked.style.setProperty("overflow-x", "visible", "important");
      picked.style.setProperty("overflow-y", "visible", "important");
      picked.style.setProperty("max-height", "none", "important");
      picked.style.setProperty("max-width", "none", "important");
      picked.style.setProperty("height", `${Math.round(height)}px`, "important");
      picked.style.setProperty("width", `${Math.round(width)}px`, "important");
    }
    scrollTarget = picked;
    return elementMetricsAfterPaint();
  }

  async function elementMetricsAfterPaint() {
    await nextPaint();
    return { ok: true, ...elementMetrics() };
  }

  function restoreExpand() {
    if (!didExpand) return;
    if (picked) {
      if (expandedStyleAttr == null) picked.removeAttribute("style");
      else picked.setAttribute("style", expandedStyleAttr);
    }
    didExpand = false;
    expandedStyleAttr = null;
  }

  function viewportMeta() {
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
    };
  }

  function rememberScrollNode(node) {
    for (let current = node; current; current = current.parentElement) {
      if (!elementScroll.has(current)) elementScroll.set(current, { left:current.scrollLeft, top:current.scrollTop });
    }
  }

  function rememberElementScroll() {
    if (!picked) return;
    picked.setAttribute("data-pageframe-keep", "1");
    rememberScrollNode(picked);
  }

  function restorePickedScroll() {
    restoreExpand();
    picked?.removeAttribute("data-pageframe-keep");
    for (const [node, offset] of elementScroll) node.scrollTo({ ...offset, behavior:"instant" });
    elementScroll.clear();
    areaMarker?.remove();
    areaMarker = null;
    picked = null;
    scrollTarget = null;
  }

  function hideOverlay() {
    if (!session) return;
    session.host.style.display = "none";
  }

  function dropOverlay() {
    if (!session) return;
    for (const stop of session.cleanups) stop();
    session.host.remove();
    session = null;
  }

  function flashError(text) {
    const note = document.createElement("div");
    note.setAttribute("data-pageframe-ignore", "1");
    note.textContent = text;
    note.style.cssText =
      "position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;padding:8px 12px;border-radius:8px;background:#3a1d16;color:#f3c7bc;font:12px/1.4 sans-serif;box-shadow:0 12px 30px rgba(3,8,14,.4);";
    document.documentElement.append(note);
    setTimeout(() => note.remove(), 4200);
  }

  function teardown(notifyCancel) {
    const wasPicking = Boolean(session);
    dropOverlay();
    restorePickedScroll();
    if (notifyCancel && wasPicking) {
      api.runtime.sendMessage({ type: "PICK_CANCELLED" }).catch(() => {});
    }
  }

  function pickerCss() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; font-family: "Segoe UI Variable", "SF Pro Text", ui-sans-serif, system-ui, sans-serif; }
      .hud {
        pointer-events: auto;
        position: fixed;
        left: 50%;
        top: 16px;
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 12px;
        width: max-content;
        max-width: calc(100vw - 24px);
        padding: 8px 10px 8px 14px;
        border-radius: 12px;
        background: #153B35;
        color: #F5F1E9;
        border: 1px solid #48665A;
        box-shadow: 0 12px 30px rgba(3, 8, 14, 0.4);
        z-index: 2;
      }
      .hud strong { font-size: 14px; font-weight: 600; }
      .hud span { color: #C2D0C5; font-size: 12px; }
      .cancel, .choice, .resize {
        pointer-events: auto;
        border: 1px solid #48665A;
        background: #224D42;
        color: #F5F1E9;
        border-radius: 12px;
        min-height: 40px;
        padding: 8px 12px;
        font: inherit;
        font-size: 13px;
        cursor: pointer;
      }
      .choice {
        border-color: #163E37;
        background: #E88669;
        color: #163E37;
      }
      button:disabled { opacity: .45; cursor: default; }
      button:focus-visible { outline: 2px solid #E88669; outline-offset: 3px; }
      button:hover:not(:disabled) { filter: brightness(1.12); }
      .surface {
        position: fixed;
        inset: 0;
        cursor: crosshair;
        pointer-events: auto;
      }
      .shade { position: absolute; inset: 0; background: rgba(11, 17, 22, 0.28); }
      .marquee {
        position: fixed;
        border: 1.5px solid #E88669;
        box-shadow: 0 0 0 1px rgba(11, 17, 22, 0.45);
        pointer-events: none;
      }
      .marquee.hidden, .ring.hidden { display: none; }
      .size {
        position: absolute;
        left: 0;
        top: calc(100% + 6px);
        padding: 2px 6px;
        border-radius: 6px;
        background: #153B35;
        color: #F5F1E9;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
      }
      .ring {
        position: fixed;
        border: 2px solid #E88669;
        background: rgba(232, 134, 105, 0.12);
        box-shadow: 0 0 0 9999px rgba(11, 17, 22, 0.28);
        pointer-events: none;
      }
      .label {
        position: absolute;
        left: -2px;
        top: -22px;
        padding: 2px 7px;
        border-radius: 6px;
        background: #E88669;
        color: #0b1116;
        font-size: 11px;
        font-weight: 650;
        white-space: nowrap;
        max-width: 280px;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    `;
  }

  function normalizeRect(a, b) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  }

  function el(tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function nextPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }
})();
