import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookmarkCheck,
  Circle,
  Clipboard,
  Copy,
  Crop,
  EyeOff,
  FilePlus2,
  Focus,
  FolderDown,
  Frame,
  Grid2x2,
  Grid3x3,
  Hand,
  Hash,
  Highlighter,
  ImagePlus,
  Link2,
  Maximize,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  Redo2,
  Scan,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlink2,
} from "lucide-react";
import { BrandMark } from "../BrandMark";
import { fetchImage } from "../capture";
import { downloadFile, ensureOriginsPermission } from "../utils";
import { RichTextEditor } from "../rich-text/RichTextEditor";
import { DEFAULT_FONT_ID } from "../rich-text/fonts";
import {
  ensureRichDoc,
  plainTextToRichDoc,
  richDocToPlainText,
  type RichTextDoc,
} from "../rich-text/tiptap-utils";
import { ExportDialog, type Destination, type ExportRegion } from "./ExportDialog";
import {
  ColorField,
  CROP_PRESETS,
  DEFAULT_BOX,
  NumberField,
  PALETTE,
  STROKES,
  TextBoxControls,
  cropPresetLabel,
  useCanvasSettings,
  type CropPreset,
} from "./controls";
import {
  deleteCanvasRecord,
  duplicateCanvasRecord,
  imageFromBlob,
  listCanvasSummaries,
  loadCanvasSource,
  parseCanvasSource,
  saveCanvasRecord,
  type CanvasImage,
  type SavedCanvasSummary,
} from "./canvas-store";
import {
  bounds,
  nextStep,
  normRect,
  stepRadius,
  textSize,
  type Pt,
  type Rect,
  type Shape,
  type TextBox,
  type Tool as ImageTool,
} from "./imageEditor";
import {
  CROP_HANDLES,
  EMPTY_CANVAS,
  PRIMARY_IMAGE,
  canvasToImage,
  center,
  clamp,
  contains,
  cropRect,
  duplicateObjects,
  fitCrop,
  hitObject,
  imageBounds,
  moveCrop,
  moveObjects,
  objectBounds,
  paintCanvas,
  previewSize,
  ratioLabel,
  rectsEqual,
  renderCanvasPreview,
  reorderObject,
  resizeBox,
  resizeCrop,
  sceneBounds,
  union,
  type CanvasDoc,
  type CanvasNode,
  type CanvasObject,
  type CropHandle,
  type ExportFormat,
} from "./canvas";

type Tool = ImageTool | "hand" | "section" | "connect" | "region";

const TOOLS: { id: Tool; key: string; label: string; icon: typeof Circle }[] = [
  { id: "select", key: "v", label: "Select and move", icon: MousePointer2 },
  { id: "hand", key: "g", label: "Pan", icon: Hand },
  { id: "pen", key: "p", label: "Pen", icon: PenLine },
  { id: "highlighter", key: "h", label: "Highlighter", icon: Highlighter },
  { id: "arrow", key: "a", label: "Arrow", icon: ArrowUpRight },
  { id: "line", key: "l", label: "Line", icon: Minus },
  { id: "rect", key: "r", label: "Rectangle", icon: Square },
  { id: "ellipse", key: "o", label: "Ellipse", icon: Circle },
  { id: "text", key: "t", label: "Text", icon: Type },
  { id: "step", key: "n", label: "Numbered step", icon: Hash },
  { id: "redact", key: "x", label: "Redact", icon: EyeOff },
  { id: "pixelate", key: "b", label: "Pixelate", icon: Grid3x3 },
  { id: "crop", key: "c", label: "Crop", icon: Crop },
  { id: "connect", key: "j", label: "Connect objects", icon: Link2 },
  { id: "section", key: "f", label: "Section", icon: Frame },
  { id: "region", key: "e", label: "Select export area", icon: Scan },
];

const TOOL_KEYS = Object.fromEntries(TOOLS.map(({ id, key }) => [key, id])) as Record<string, Tool>;
const NO_SELECTION = new Set<string>();
const COLOR_DRAG_GAP_MS = 1000;

interface View {
  x: number;
  y: number;
  zoom: number;
}
const INITIAL_VIEW: View = { x: 0, y: 0, zoom: 1 };

type Editable = (Shape & { type: "text" }) | (CanvasNode & { type: "section" });

type Gesture =
  | { type: "pan"; screen: Pt; view: View }
  | { type: "box"; tool: "section" | "region" | "select"; start: Pt; last: Rect }
  | { type: "crop-draw"; start: Pt; last: Rect | null; previousDraft: Rect | null }
  | { type: "crop-move"; start: Pt; initial: Rect; moved: boolean; previousDraft: Rect | null }
  | { type: "crop-resize"; handle: CropHandle; start: Pt; initial: Rect; moved: boolean; previousDraft: Rect | null }
  | { type: "draw"; shape: Shape }
  | { type: "move"; start: Pt; ids: Set<string>; next: CanvasDoc }
  | { type: "resize"; object: CanvasObject; start: Pt; next: CanvasDoc }
  | {
      type: "box-resize";
      object: Shape & { type: "text" };
      handle: CropHandle;
      start: Pt;
      initial: Rect;
      next: CanvasDoc;
    };

const CROP_HANDLE_CURSORS: Record<CropHandle, string> = {
  nw: "cv-cursor-nwse",
  se: "cv-cursor-nwse",
  ne: "cv-cursor-nesw",
  sw: "cv-cursor-nesw",
  n: "cv-cursor-ns",
  s: "cv-cursor-ns",
  e: "cv-cursor-ew",
  w: "cv-cursor-ew",
};

function cropHandlePoint(rect: Rect, handle: CropHandle): Pt {
  return {
    x: handle.includes("w") ? rect.x : handle.includes("e") ? rect.x + rect.w : rect.x + rect.w / 2,
    y: handle.includes("n") ? rect.y : handle.includes("s") ? rect.y + rect.h : rect.y + rect.h / 2,
  };
}

function boxHandleLabel(handle: CropHandle, subject = "crop"): string {
  switch (handle) {
    case "nw":
      return `Resize ${subject} from top-left corner`;
    case "n":
      return `Resize ${subject} from top edge`;
    case "ne":
      return `Resize ${subject} from top-right corner`;
    case "e":
      return `Resize ${subject} from right edge`;
    case "se":
      return `Resize ${subject} from bottom-right corner`;
    case "s":
      return `Resize ${subject} from bottom edge`;
    case "sw":
      return `Resize ${subject} from bottom-left corner`;
    case "w":
      return `Resize ${subject} from left edge`;
  }
}

const cropHandleLabel = (handle: CropHandle) => boxHandleLabel(handle, "crop");

const isEditable = (object: CanvasObject): object is Editable =>
  object.type === "text" || object.type === "section";

function replaceObject(doc: CanvasDoc, object: CanvasObject): CanvasDoc {
  if ("rect" in object) {
    return {
      ...doc,
      nodes: doc.nodes.some((node) => node.id === object.id)
        ? doc.nodes.map((node) => (node.id === object.id ? object : node))
        : [...doc.nodes, object],
    };
  }
  return {
    ...doc,
    shapes: doc.shapes.some((shape) => shape.id === object.id)
      ? doc.shapes.map((shape) => (shape.id === object.id ? object : shape))
      : [...doc.shapes, object],
  };
}

function legacyBox(shape: Shape): TextBox {
  const rect = bounds(shape);
  return {
    ...DEFAULT_BOX,
    w: Math.max(160, Math.ceil(rect.w) + 28),
    h: Math.max(72, Math.ceil(rect.h) + 24),
    fontSize: textSize(shape.width),
    opacity: 0,
    borderWidth: 0,
    padding: 12,
    fontFamily: DEFAULT_FONT_ID,
  };
}

function IconBtn({
  label,
  active,
  disabled,
  onClick,
  children,
  testId,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={`cv-icon-btn ${active ? "is-active" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={active !== undefined ? active : undefined}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

export function CanvasEditor({ initialSearch }: { initialSearch?: string }) {
  const [search, setSearch] = React.useState(() => initialSearch ?? location.search);
  const [sessionKey, setSessionKey] = React.useState(0);

  const navigateSearch = React.useCallback((nextSearch: string) => {
    setSearch(nextSearch);
    setSessionKey((k) => k + 1);
    try {
      const nextUrl = nextSearch ? `${location.pathname}${nextSearch}` : location.pathname;
      history.replaceState(null, "", nextUrl);
    } catch {
      // ignore in non-browser test envs
    }
  }, []);

  return <CanvasSession key={`${sessionKey}:${search}`} search={search} onNavigate={navigateSearch} />;
}

function CanvasSession({
  search,
  onNavigate,
}: {
  search: string;
  onNavigate: (nextSearch: string) => void;
}) {
  const source = React.useMemo(() => parseCanvasSource(search), [search]);
  const [settings, setSettings] = useCanvasSettings();
  const [savedId, setSavedId] = React.useState<string | null>(
    source?.kind === "saved" ? source.id : null,
  );
  const [base, setBase] = React.useState<CanvasImage | null>(null);
  const [images, setImages] = React.useState(new Map<string, CanvasImage>());
  const [doc, setDoc] = React.useState<CanvasDoc>(() => ({
    ...EMPTY_CANVAS,
    background: settings.background,
  }));
  const [savedDoc, setSavedDoc] = React.useState(doc);
  const [history, setHistory] = React.useState<CanvasDoc[]>([]);
  const [future, setFuture] = React.useState<CanvasDoc[]>([]);
  const [lastTool, setTool] = useLastTool();
  const [selected, setSelected] = React.useState<Set<string>>(NO_SELECTION);
  const [region, setRegion] = React.useState<Rect | null>(null);
  const [connectionStart, setConnectionStart] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Shape | null>(null);
  const [boxDraft, setBoxDraft] = React.useState<Rect | null>(null);
  const [cropDraft, setCropDraft] = React.useState<Rect | null>(null);
  const [dragCursor, setDragCursor] = React.useState<string | null>(null);
  const [motion, setMotion] = React.useState<CanvasDoc | null>(null);
  const [editing, setEditing] = React.useState<Editable | null>(null);
  const [destination, setDestination] = React.useState<Destination | null>(null);
  const [keepEditable, setKeepEditable] = React.useState(true);
  const [pendingNav, setPendingNav] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [suggestedName, setSuggestedName] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(!!source);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [pendingExternalImage, setPendingExternalImage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [space, setSpace] = React.useState(false);
  const [view, setView] = React.useState(INITIAL_VIEW);
  const [viewport, setViewport] = React.useState({ w: 0, h: 0 });
  const [savedList, setSavedList] = React.useState<SavedCanvasSummary[]>([]);
  const [fontsTick, setFontsTick] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    if (typeof document !== "undefined" && "fonts" in document && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) setFontsTick((n) => n + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const stageRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const gesture = React.useRef<Gesture | null>(null);
  const colorStep = React.useRef<{ field: string; at: number } | null>(null);
  const needsFit = React.useRef(true);

  const refreshSavedList = React.useCallback(() => {
    void listCanvasSummaries()
      .then(setSavedList)
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    refreshSavedList();
  }, [refreshSavedList]);

  const saveable = !!base || doc.nodes.length > 0 || doc.shapes.length > 0;
  const dirty = doc !== savedDoc || (!savedId && !!base);
  const objects = [...doc.nodes, ...doc.shapes].filter((object) => selected.has(object.id));
  const active = objects.length === 1 ? objects[0] : undefined;
  const liveDoc = motion ?? doc;
  const tool: Tool = lastTool === "crop" && !base ? "select" : lastTool;
  const cropping = tool === "crop";
  const board = sceneBounds(base?.image ?? null, doc);
  const scene = React.useMemo(
    () => sceneBounds(base?.image ?? null, liveDoc, draft, cropping),
    [base, liveDoc, draft, cropping],
  );
  const decodedImages = React.useMemo(
    () => new Map([...images].map(([id, file]) => [id, file.image])),
    [images],
  );

  React.useEffect(() => {
    const key = new URLSearchParams(search).get("importImage");
    if (!key || !key.startsWith("pendingImage:") || !globalThis.chrome?.storage?.session) return;
    let cancelled = false;
    void chrome.storage.session.get(key).then((stored) => {
      if (cancelled) return;
      const entry = stored[key] as { url?: string; deadline?: number } | undefined;
      if (entry?.url && (!entry.deadline || entry.deadline > Date.now())) {
        setPendingExternalImage(entry.url);
      } else {
        setError("That image request expired. Right-click the image again to edit it in Canvas.");
      }
      void chrome.storage.session.remove(key).catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [search]);

  const loadPendingExternalImage = async () => {
    if (!pendingExternalImage) return;
    setBusy(true);
    setError(null);
    try {
      const granted = await ensureOriginsPermission([pendingExternalImage]);
      if (!granted) {
        setError("Allow site access to load this cross-origin image into Canvas.");
        return;
      }
      const blob = await fetchImage(pendingExternalImage);
      const name = (new URL(pendingExternalImage).pathname.split("/").pop() || "image").slice(0, 80);
      const loaded = await imageFromBlob(blob, name);
      setBase(loaded);
      setSuggestedName(name);
      setPendingExternalImage(null);
      needsFit.current = true;
      onNavigate("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load that image.");
    } finally {
      setBusy(false);
    }
  };

  React.useEffect(() => {
    if (!source) return;
    let cancelled = false;
    void loadCanvasSource(source)
      .then((loaded) => {
        if (cancelled) return;
        setSavedId(loaded.id);
        setBase(loaded.base);
        setImages(loaded.images);
        setSuggestedName(loaded.title ?? null);
        setDoc(loaded.doc);
        setSavedDoc(loaded.doc);
        setCropDraft(null);
        needsFit.current = true;
      })
      .catch((cause) => {
        if (!cancelled) {
          setLoadFailed(true);
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  React.useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function measure(entry: { width: number; height: number }) {
      setViewport({ w: entry.width, h: entry.height });
    }
    measure(stage.getBoundingClientRect());
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(([entry]) => measure(entry.contentRect));
      observer.observe(stage);
      return () => observer.disconnect();
    }
  }, []);

  const fit = (rect: Rect, fixedZoom?: number, maxZoom = 1) => {
    const w = viewport.w || 800;
    const h = viewport.h || 600;
    const zoom = fixedZoom ?? clamp(Math.min((w - 72) / rect.w, (h - 72) / rect.h), 0.01, maxZoom);
    const middle = center(rect);
    setView({ zoom, x: w / 2 - middle.x * zoom, y: h / 2 - middle.y * zoom });
  };

  React.useLayoutEffect(() => {
    if (!needsFit.current || loading || !viewport.w || !viewport.h) return;
    needsFit.current = false;
    fit(scene);
  });

  React.useEffect(() => {
    if (!canvasRef.current || !saveable) return;
    paintCanvas(canvasRef.current, base?.image ?? null, liveDoc, decodedImages, scene, {
      ...previewSize(scene, view.zoom),
      draft,
      revealCrop: cropping,
    });
  }, [base, liveDoc, decodedImages, scene, draft, cropping, saveable, view.zoom, fontsTick]);

  const commit = (next: CanvasDoc, colorField?: string) => {
    if (next === doc) return;
    const now = performance.now();
    const previousStep = colorStep.current;
    const sameDrag =
      !!colorField && previousStep?.field === colorField && now - previousStep.at < COLOR_DRAG_GAP_MS;
    colorStep.current = colorField ? { field: colorField, at: now } : null;
    if (!sameDrag) setHistory((previous) => [...previous.slice(-79), doc]);
    setFuture([]);
    setDoc(next);
    setStatus(null);
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    colorStep.current = null;
    setFuture((rest) => [doc, ...rest]);
    setHistory(history.slice(0, -1));
    setDoc(previous);
    setCropDraft(null);
    setSelected(NO_SELECTION);
    setStatus(null);
  };

  const redo = () => {
    const next = future[0];
    if (!next) return;
    colorStep.current = null;
    setHistory((rest) => [...rest, doc]);
    setFuture(future.slice(1));
    setDoc(next);
    setCropDraft(null);
    setSelected(NO_SELECTION);
    setStatus(null);
  };

  const removeSelected = () => {
    if (!objects.length) return;
    commit({
      ...doc,
      shapes: doc.shapes.filter((shape) => !selected.has(shape.id)),
      nodes: doc.nodes.filter((node) => !selected.has(node.id)),
      connections: doc.connections.filter(
        (edge) => !selected.has(edge.from) && !selected.has(edge.to),
      ),
    });
    setSelected(NO_SELECTION);
  };

  const duplicateSelected = () => {
    if (!objects.length) return;
    const res = duplicateObjects(doc, selected);
    commit(res.doc);
    setSelected(res.ids);
  };

  const chooseTool = (value: Tool) => {
    if (value === "crop" && !base) return;
    if (value !== "crop") setCropDraft(null);
    setTool(value);
    setSelected(NO_SELECTION);
    setConnectionStart(null);
    if (value === "region") setRegion(null);
  };

  const requestNav = (nextSearch: string) => {
    if (busy) return;
    if (!dirty) {
      onNavigate(nextSearch);
      return;
    }
    setPendingNav(nextSearch);
  };

  const zoomAt = React.useCallback((factor: number, anchor: Pt) => {
    setView((previous) => {
      const zoom = clamp(previous.zoom * factor, 0.01, 24);
      const ratio = zoom / previous.zoom;
      return {
        zoom,
        x: anchor.x - (anchor.x - previous.x) * ratio,
        y: anchor.y - (anchor.y - previous.y) * ratio,
      };
    });
  }, []);

  const stageCenter = { x: viewport.w / 2, y: viewport.h / 2 };
  const screenAt = (clientX: number, clientY: number): Pt => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const worldAt = (point: Pt): Pt => ({
    x: (point.x - view.x) / view.zoom,
    y: (point.y - view.y) / view.zoom,
  });
  const selection = region ?? (objects.length ? union(objects.map(objectBounds)) : null);
  const selectedFit = () => {
    if (selection) fit(selection, undefined, 24);
  };

  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest("button, input, select, [data-canvas-overlay]")) {
        return;
      }
      event.preventDefault();
      const scale =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? stage.clientHeight
            : 1;
      if (event.ctrlKey || event.metaKey || space) {
        const rect = stage.getBoundingClientRect();
        zoomAt(Math.exp(clamp(-event.deltaY * scale * 0.008, -1, 1)), {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
      } else {
        const horizontal = event.shiftKey && !event.deltaX;
        setView((current) => ({
          ...current,
          x: current.x - scale * (horizontal ? event.deltaY : event.deltaX),
          y: current.y - scale * (horizontal ? 0 : event.deltaY),
        }));
      }
    };
    let previousScale = 1;
    const onMagnify = (event: Event) => {
      const { scale, clientX, clientY } = event as Event & {
        scale: number;
        clientX: number;
        clientY: number;
      };
      if (!Number.isFinite(scale) || scale <= 0) return;
      event.preventDefault();
      if (event.type === "gesturestart") {
        previousScale = scale;
      } else {
        const rect = stage.getBoundingClientRect();
        const x = Number.isFinite(clientX) ? clientX - rect.left : rect.width / 2;
        const y = Number.isFinite(clientY) ? clientY - rect.top : rect.height / 2;
        zoomAt(scale / previousScale, { x, y });
        previousScale = scale;
      }
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    stage.addEventListener("gesturestart", onMagnify, { passive: false });
    stage.addEventListener("gesturechange", onMagnify, { passive: false });
    return () => {
      stage.removeEventListener("wheel", onWheel);
      stage.removeEventListener("gesturestart", onMagnify);
      stage.removeEventListener("gesturechange", onMagnify);
    };
  }, [zoomAt, space]);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        busy ||
        editing ||
        destination ||
        pendingNav !== null ||
        (target instanceof Element &&
          target.closest('input, textarea, select, [contenteditable], [role="dialog"]'))
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      const mod = event.metaKey || event.ctrlKey;
      if (key === " " && !mod && !(target instanceof Element && target.closest("button, a"))) {
        event.preventDefault();
        setSpace(true);
        return;
      }
      if (key === "z" && mod) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && key === "a") {
        event.preventDefault();
        setSelected(new Set([...doc.nodes, ...doc.shapes].map((object) => object.id)));
        return;
      }
      if (mod && key === "d") {
        if (objects.length) {
          event.preventDefault();
          duplicateSelected();
        }
        return;
      }
      if (mod || event.altKey) return;
      if (key === "enter" && cropping && cropDraft && !(target instanceof Element && target.closest("button, a"))) {
        event.preventDefault();
        applyCrop();
        return;
      }
      if (key === "escape") {
        if (gesture.current) {
          endGesture(true);
        } else if (cropping && cropDraft) {
          cancelCrop();
        }
        setSelected(NO_SELECTION);
        setRegion(null);
        setConnectionStart(null);
        setDraft(null);
        setBoxDraft(null);
        setMotion(null);
      } else if (key === "backspace" || key === "delete") {
        if (objects.length) {
          event.preventDefault();
          removeSelected();
        }
      } else if (key === "+" || key === "=") {
        event.preventDefault();
        zoomAt(1.25, stageCenter);
      } else if (key === "-") {
        event.preventDefault();
        zoomAt(0.8, stageCenter);
      } else if (key === "0") {
        event.preventDefault();
        fit(board, 1);
      } else if (event.shiftKey && event.code === "Digit1") {
        event.preventDefault();
        fit(board, undefined, 24);
      } else if (event.shiftKey && event.code === "Digit2") {
        event.preventDefault();
        selectedFit();
      } else if (
        target === stageRef.current &&
        ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)
      ) {
        event.preventDefault();
        const horizontal = key === "arrowleft" ? -1 : key === "arrowright" ? 1 : 0;
        const vertical = key === "arrowup" ? -1 : key === "arrowdown" ? 1 : 0;
        if (objects.length) {
          const distance = event.shiftKey ? 10 : 1;
          commit(moveObjects(doc, selected, horizontal * distance, vertical * distance));
        } else {
          setView((current) => ({
            ...current,
            x: current.x - horizontal * 48,
            y: current.y - vertical * 48,
          }));
        }
      } else if (TOOL_KEYS[key]) {
        event.preventDefault();
        chooseTool(TOOL_KEYS[key]);
      }
    };
    const release = (event: KeyboardEvent) => {
      if (event.key === " ") setSpace(false);
    };
    const blur = () => setSpace(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", blur);
    };
  });

  const changeColor = (color: string, colorField?: string) => {
    setSettings((current) => ({ ...current, color }));
    if (editing?.type === "text") {
      setEditing((current) => (current?.type === "text" ? { ...current, color } : current));
      return;
    }
    if (active && active.type !== "image") commit(replaceObject(doc, { ...active, color }), colorField);
  };
  const changeWidth = (width: number) => {
    setSettings((current) => ({ ...current, width }));
    if (active && !("rect" in active) && active.type !== "step" && active.type !== "text") {
      commit(replaceObject(doc, { ...active, width: scaled(width) }));
    }
  };
  const scaled = (width: number) => Math.round(width * Math.max(1, (base?.image.naturalWidth ?? 1) / 1200));
  const defaultDiameter = settings.marker ?? Math.round(stepRadius(scaled(settings.width)) * 2);
  const currentBox =
    editing?.type === "text"
      ? editing.box ?? DEFAULT_BOX
      : active?.type === "text"
        ? active.box ?? legacyBox(active)
        : settings.box ?? DEFAULT_BOX;
  const diameter =
    active?.type === "step" ? active.diameter ?? Math.round(stepRadius(active.width) * 2) : defaultDiameter;
  const cropLimit = base ? imageBounds(base.image) : board;
  const cropRatio = (preset: CropPreset, custom = settings.customRatio) => {
    if (preset === "free") return null;
    if (preset === "original") return cropLimit.w / cropLimit.h;
    const [w, h] = preset === "custom" ? custom : preset.split(":").map(Number);
    return w / h;
  };
  const changeCrop = (preset: CropPreset, custom = settings.customRatio) => {
    setSettings((current) => ({ ...current, crop: preset, customRatio: custom }));
    if (preset !== "free") setCropDraft(fitCrop(cropLimit, cropRatio(preset, custom)));
  };
  const applyCrop = () => {
    if (!cropDraft) return;
    if (!rectsEqual(cropDraft, doc.crop)) commit({ ...doc, crop: cropDraft });
    setCropDraft(null);
    setTool("select");
  };
  const cancelCrop = () => {
    setCropDraft(null);
  };
  const activeCrop = cropping ? cropDraft ?? doc.crop : null;
  const hasPendingCrop = cropping && cropDraft !== null;

  const beginText = (point: Pt) => {
    const box: TextBox = {
      ...DEFAULT_BOX,
      ...(settings.box ?? {}),
    };
    setEditing({
      type: "text",
      id: crypto.randomUUID(),
      color: settings.color,
      width: scaled(settings.width),
      points: [point],
      text: "",
      richDoc: plainTextToRichDoc(""),
      box,
    });
  };

  const startCropMove = (event: React.PointerEvent) => {
    if (
      space ||
      event.button !== 0 ||
      busy ||
      loading ||
      loadFailed ||
      editing ||
      destination ||
      gesture.current ||
      !activeCrop
    ) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    stageRef.current!.focus({ preventScroll: true });
    stageRef.current!.setPointerCapture?.(event.pointerId);
    const point = worldAt(screenAt(event.clientX, event.clientY));
    gesture.current = {
      type: "crop-move",
      start: point,
      initial: activeCrop,
      moved: false,
      previousDraft: cropDraft,
    };
    setDragCursor("cv-cursor-grabbing");
  };

  const startCropResize = (handle: CropHandle, event: React.PointerEvent) => {
    if (
      space ||
      event.button !== 0 ||
      busy ||
      loading ||
      loadFailed ||
      editing ||
      destination ||
      gesture.current ||
      !activeCrop
    ) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    stageRef.current!.focus({ preventScroll: true });
    stageRef.current!.setPointerCapture?.(event.pointerId);
    const point = worldAt(screenAt(event.clientX, event.clientY));
    gesture.current = {
      type: "crop-resize",
      handle,
      start: point,
      initial: activeCrop,
      moved: false,
      previousDraft: cropDraft,
    };
    setDragCursor(CROP_HANDLE_CURSORS[handle]);
  };

  const onDown = (event: React.PointerEvent) => {
    if (
      busy ||
      loading ||
      loadFailed ||
      editing ||
      destination ||
      gesture.current ||
      (event.button !== 0 && event.button !== 1)
    ) {
      return;
    }
    if (event.target instanceof Element && event.target.closest("button, [data-canvas-overlay]")) return;
    event.preventDefault();
    stageRef.current!.focus({ preventScroll: true });
    stageRef.current!.setPointerCapture?.(event.pointerId);
    const screen = screenAt(event.clientX, event.clientY);
    const point = worldAt(screen);
    if (space || event.button === 1 || tool === "hand") {
      gesture.current = { type: "pan", screen, view };
      return;
    }
    if (tool === "connect") {
      const targetText = [...doc.shapes]
        .reverse()
        .find((shape) => shape.type === "text" && contains(bounds(shape), point));
      const node = [...doc.nodes]
        .reverse()
        .find((candidate) => contains(candidate.rect, point) && candidate.type !== "section");
      const id =
        targetText?.id ??
        node?.id ??
        (base && contains(doc.crop ?? cropLimit, point) ? PRIMARY_IMAGE : null);
      if (!id) {
        setConnectionStart(null);
        return;
      }
      if (!connectionStart || id === connectionStart) {
        setConnectionStart(id);
        return;
      }
      if (!doc.connections.some((edge) => edge.from === connectionStart && edge.to === id)) {
        commit({
          ...doc,
          connections: [
            ...doc.connections,
            {
              id: crypto.randomUUID(),
              from: connectionStart,
              to: id,
              color: settings.color,
              width: settings.width / 2,
            },
          ],
        });
      }
      setConnectionStart(null);
      return;
    }
    if (tool === "select") {
      const hit = hitObject(doc, point);
      if (hit) {
        const ids = new Set(event.shiftKey || selected.has(hit.id) ? selected : NO_SELECTION);
        if (event.shiftKey && ids.has(hit.id)) ids.delete(hit.id);
        else ids.add(hit.id);
        setSelected(ids);
        if (ids.has(hit.id)) gesture.current = { type: "move", start: point, ids, next: doc };
        return;
      }
      setSelected(NO_SELECTION);
    }
    if (tool === "crop") {
      if (activeCrop && contains(activeCrop, point)) {
        gesture.current = {
          type: "crop-move",
          start: point,
          initial: activeCrop,
          moved: false,
          previousDraft: cropDraft,
        };
        setDragCursor("cv-cursor-grabbing");
      } else {
        gesture.current = { type: "crop-draw", start: point, last: null, previousDraft: cropDraft };
      }
      return;
    }
    if (tool === "select" || tool === "region" || tool === "section") {
      const last = normRect(point, point);
      setBoxDraft(last);
      gesture.current = { type: "box", tool, start: point, last };
      return;
    }
    if (tool === "text") {
      beginText(point);
      return;
    }
    const id = crypto.randomUUID();
    const color = settings.color;
    const width = scaled(settings.width);
    if (tool === "step") {
      commit(
        replaceObject(doc, {
          id,
          type: "step",
          color,
          width,
          points: [point],
          n: nextStep(doc.shapes),
          diameter: defaultDiameter,
        }),
      );
      return;
    }
    const shape: Shape = { id, type: tool, color, width, points: [point, point] };
    gesture.current = { type: "draw", shape };
    setDraft(shape);
  };

  const onMove = (event: React.PointerEvent) => {
    const drag = gesture.current;
    if (!drag) return;
    const screen = screenAt(event.clientX, event.clientY);
    const point = worldAt(screen);
    if (drag.type === "pan") {
      setView({
        ...drag.view,
        x: drag.view.x + screen.x - drag.screen.x,
        y: drag.view.y + screen.y - drag.screen.y,
      });
    } else if (drag.type === "crop-draw") {
      const next = cropRect(drag.start, point, cropRatio(settings.crop), cropLimit);
      if (drag.last || (next.w * view.zoom >= 4 && next.h * view.zoom >= 4)) {
        drag.last = next;
        setCropDraft(next);
      }
    } else if (drag.type === "crop-move") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) * view.zoom <= 1) return;
      drag.moved = true;
      setCropDraft(moveCrop(drag.initial, dx, dy, cropLimit));
    } else if (drag.type === "crop-resize") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) * view.zoom <= 1) return;
      drag.moved = true;
      const origin = cropHandlePoint(drag.initial, drag.handle);
      setCropDraft(
        resizeCrop(
          drag.initial,
          drag.handle,
          { x: origin.x + dx, y: origin.y + dy },
          cropRatio(settings.crop),
          cropLimit,
        ),
      );
    } else if (drag.type === "box") {
      drag.last = normRect(drag.start, point);
      setBoxDraft(drag.last);
    } else if (drag.type === "draw") {
      const freehand = drag.shape.type === "pen" || drag.shape.type === "highlighter";
      drag.shape = {
        ...drag.shape,
        points: freehand ? [...drag.shape.points, point] : [drag.shape.points[0], point],
      };
      setDraft(drag.shape);
    } else if (drag.type === "move") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      if (Math.hypot(dx, dy) * view.zoom > 2 || drag.next !== doc) {
        drag.next = moveObjects(
          doc,
          drag.ids,
          event.shiftKey && Math.abs(dx) < Math.abs(dy) ? 0 : dx,
          event.shiftKey && Math.abs(dx) >= Math.abs(dy) ? 0 : dy,
        );
        setMotion(drag.next);
      }
    } else if (drag.type === "box-resize") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      const origin = cropHandlePoint(drag.initial, drag.handle);
      const nextRect = resizeBox(drag.initial, drag.handle, { x: origin.x + dx, y: origin.y + dy }, 64, 40);
      const existingBox = drag.object.box ?? legacyBox(drag.object);
      const resized: Shape = {
        ...drag.object,
        points: [{ x: nextRect.x, y: nextRect.y }],
        box: { ...existingBox, w: nextRect.w, h: nextRect.h },
      };
      drag.next = replaceObject(doc, resized);
      setMotion(drag.next);
    } else {
      const object = drag.object;
      const rect = objectBounds(object);
      const w = Math.round(clamp(rect.w + point.x - drag.start.x, 20, 16384));
      const h = Math.round(clamp(rect.h + point.y - drag.start.y, 20, 16384));
      let resized: CanvasObject;
      if ("rect" in object) {
        resized = {
          ...object,
          rect: {
            ...rect,
            w,
            h: object.type === "image" && !event.shiftKey ? Math.max(1, Math.round((w * rect.h) / rect.w)) : h,
          },
        };
      } else if (object.type === "text") {
        resized = {
          ...object,
          points: [{ x: rect.x, y: rect.y }],
          box: { ...(object.box ?? legacyBox(object)), w, h },
        };
      } else {
        resized = { ...object, diameter: Math.round(clamp(Math.max(w, h), 12, 1600)) };
      }
      drag.next = replaceObject(doc, resized);
      setMotion(drag.next);
    }
  };

  const endGesture = (cancelled: boolean) => {
    const drag = gesture.current;
    gesture.current = null;
    setDragCursor(null);
    setMotion(null);
    setBoxDraft(null);
    setDraft(null);
    if (!drag) return;
    if (drag.type === "crop-draw" || drag.type === "crop-move" || drag.type === "crop-resize") {
      if (cancelled) setCropDraft(drag.previousDraft);
      else if (drag.type === "crop-draw" && drag.last && (drag.last.w * view.zoom < 4 || drag.last.h * view.zoom < 4)) {
        setCropDraft(drag.previousDraft);
      }
      return;
    }
    if (cancelled) return;
    if (drag.type === "move" || drag.type === "resize" || drag.type === "box-resize") commit(drag.next);
    if (drag.type === "draw") {
      const first = drag.shape.points[0];
      const last = drag.shape.points.at(-1)!;
      if (drag.shape.points.length > 2 || Math.hypot(first.x - last.x, first.y - last.y) * view.zoom >= 3) {
        commit(replaceObject(doc, drag.shape));
      }
    }
    if (drag.type === "box") {
      const r = drag.last;
      if (r.w * view.zoom < 4 || r.h * view.zoom < 4) return;
      if (drag.tool === "region") setRegion(r);
      if (drag.tool === "section") {
        setEditing({
          type: "section",
          id: crypto.randomUUID(),
          color: settings.color,
          rect: r,
          text: "Untitled section",
        });
      }
      if (drag.tool === "select") {
        setSelected(
          new Set(
            [...doc.nodes, ...doc.shapes]
              .filter((object) => contains(r, center(objectBounds(object))))
              .map((object) => object.id),
          ),
        );
      }
    }
  };

  const importImages = async (files: File[], point?: Pt) => {
    if (busy || loading || loadFailed || !files.length) return;
    setBusy(true);
    setError(null);
    try {
      const decoded = await Promise.all(files.map((file) => imageFromBlob(file, file.name)));
      let next = doc;
      const first = !saveable && !savedId ? decoded.shift()! : null;
      if (first) {
        setBase(first);
        setCropDraft(null);
        next = { ...doc, background: settings.background };
        needsFit.current = true;
      }
      const at = point ?? worldAt(stageCenter);
      const additional = new Map(images);
      let x = first ? first.image.naturalWidth + 24 : at.x;
      for (const file of decoded) {
        const id = crypto.randomUUID();
        const suffix = file.name.split(".").pop()?.match(/^[a-z0-9]{2,8}$/i)?.[0] ?? "img";
        const asset = `canvas-${id}.${suffix}`;
        const scale = Math.min(1, 900 / Math.max(file.image.naturalWidth, file.image.naturalHeight));
        const rect = {
          x,
          y: first ? 0 : at.y,
          w: Math.max(1, Math.round(file.image.naturalWidth * scale)),
          h: Math.max(1, Math.round(file.image.naturalHeight * scale)),
        };
        next = replaceObject(next, { id, type: "image", color: settings.color, asset, rect });
        additional.set(asset, { ...file, name: asset });
        x += rect.w + 24;
      }
      setImages(additional);
      commit(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  React.useEffect(() => {
    const acceptsPaste = (event: Event) =>
      !busy &&
      !loading &&
      !loadFailed &&
      !destination &&
      !event.defaultPrevented &&
      event.target instanceof Element &&
      !event.target.closest('input, textarea, [contenteditable], [role="dialog"]');
    const beforePaste = (event: Event) => {
      if (acceptsPaste(event)) event.preventDefault();
    };
    const paste = (event: ClipboardEvent) => {
      if (!acceptsPaste(event)) return;
      const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
        file.type.startsWith("image/"),
      );
      if (!files.length) return;
      event.preventDefault();
      void importImages(files);
    };
    window.addEventListener("beforepaste", beforePaste);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("beforepaste", beforePaste);
      window.removeEventListener("paste", paste);
    };
  });

  const openExport = (to: Destination) => {
    if (!saveable || busy || loading) return;
    setError(null);
    setStatus(null);
    setDestination(to);
    setKeepEditable(true);
    if (to === "saved") setTitle(suggestedName || `Canvas ${new Date().toLocaleString()}`);
    if (to === "folder") setTitle(suggestedName || "Canvas");
  };

  const exportRegions: ExportRegion[] = [];
  if (region) exportRegions.push({ id: "area", label: "Selected area", rect: union([region]) });
  if (active?.type === "section") {
    exportRegions.push({ id: active.id, label: active.text, rect: union([active.rect]) });
  }
  if (base && !doc.nodes.length) {
    exportRegions.push({
      id: "image",
      label: doc.crop ? "Cropped image" : "Original image area",
      rect: union([doc.crop ?? imageBounds(base.image)]),
    });
  }
  exportRegions.push({ id: "canvas", label: "Whole canvas", rect: board });
  if (objects.length && active?.type !== "section") {
    exportRegions.push({
      id: "selected",
      label: "Selected objects’ area",
      rect: union(objects.map(objectBounds)),
    });
  }
  for (const node of doc.nodes) {
    if (node.type === "section" && node.id !== active?.id) {
      exportRegions.push({ id: node.id, label: node.text, rect: union([node.rect]) });
    }
  }

  const exportImage = async (rect: Rect, w: number, h: number) => {
    const to = destination;
    if (!to || busy) return;
    setBusy(true);
    setError(null);
    if (typeof document !== "undefined" && "fonts" in document && document.fonts?.ready) {
      await document.fonts.ready;
    }
    const render = (area: Rect, width: number, height: number, format: ExportFormat) => {
      const output = document.createElement("canvas");
      paintCanvas(output, base?.image ?? null, doc, decodedImages, area, {
        w: width,
        h: height,
        matte: format === "jpeg" ? settings.export.matte : undefined,
      });
      return canvasToImage(output, format, settings.export.quality);
    };
    try {
      if (to === "saved" && keepEditable) {
        const preview = await renderCanvasPreview(board, (width, height) =>
          render(board, width, height, "png"),
        );
        const assets: Record<string, { blob: Blob; name: string }> = {};
        const refs = new Set(doc.nodes.flatMap((n) => (n.type === "image" ? [n.asset] : [])));
        for (const ref of refs) {
          const img = images.get(ref);
          if (img) assets[ref] = { blob: img.blob, name: img.name };
        }
        const now = Date.now();
        const id = savedId || crypto.randomUUID();
        const finalTitle = title.trim() || suggestedName || `Canvas ${new Date().toLocaleString()}`;
        await saveCanvasRecord({
          id,
          title: finalTitle,
          createdAt: now,
          updatedAt: now,
          editable: true,
          width: preview.w,
          height: preview.h,
          docJson: JSON.stringify(doc),
          baseBlob: base?.blob ?? null,
          baseName: base?.name ?? null,
          assets,
          previewBlob: preview.blob,
        });
        setSavedId(id);
        setSuggestedName(finalTitle);
        setSavedDoc(doc);
        refreshSavedList();
        setStatus(savedId ? "Saved. The original is kept." : "Saved to TabsPlus Canvases.");
        setDestination(null);
        return;
      }

      const format = settings.export.format;
      const blob = await render(rect, w, h, format);

      if (to === "saved") {
        const now = Date.now();
        const finalTitle = title.trim() || `Canvas ${new Date().toLocaleString()}`;
        await saveCanvasRecord({
          id: crypto.randomUUID(),
          title: finalTitle,
          createdAt: now,
          updatedAt: now,
          editable: false,
          width: w,
          height: h,
          docJson: JSON.stringify(EMPTY_CANVAS),
          baseBlob: null,
          baseName: null,
          assets: {},
          previewBlob: blob,
        });
        refreshSavedList();
        setStatus("Saved a flattened copy to TabsPlus Canvases.");
      } else if (to === "folder") {
        const ext = format === "jpeg" ? "jpg" : format;
        const cleanStem = (title.trim() || "Canvas")
          .replace(/\.(png|jpe?g|webp)$/i, "")
          .replace(/[<>:"/\\|?*]+/g, "-")
          .slice(0, 100);
        const filename = `${cleanStem || "Canvas"}.${ext}`;
        downloadFile(blob, filename);
        setStatus(`Downloaded ${filename}`);
      } else {
        // Clipboard API universally accepts image/png; render PNG for clipboard if another format was chosen
        const clipBlob = format === "png" ? blob : await render(rect, w, h, "png");
        await navigator.clipboard.write([new ClipboardItem({ "image/png": clipBlob })]);
        setStatus("Copied to clipboard.");
      }
      setDestination(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const activeCropRatio = cropRatio(settings.crop);
  const activeCropMatchesPreset =
    !!activeCrop &&
    !!activeCropRatio &&
    activeCrop.h > 0 &&
    Math.abs(activeCrop.w / activeCrop.h - activeCropRatio) < 0.02;
  const projected = (rect: Rect): React.CSSProperties => ({
    left: view.x + rect.x * view.zoom,
    top: view.y + rect.y * view.zoom,
    width: rect.w * view.zoom,
    height: rect.h * view.zoom,
  });
  const updateBackground = (background: string | null, colorField?: string) => {
    setSettings((current) => ({ ...current, background }));
    commit({ ...doc, background }, colorField);
  };
  const editObject = (object: Editable) => {
    if (object.type !== "text") {
      setEditing(object);
      return;
    }
    const rect = bounds(object);
    const box = object.box ? { ...DEFAULT_BOX, ...object.box } : legacyBox(object);
    setEditing({
      ...object,
      points: [{ x: rect.x, y: rect.y }],
      richDoc: ensureRichDoc(object.richDoc, object.text ?? ""),
      box,
    });
  };

  const stageCursorClass =
    dragCursor ??
    (space || tool === "hand"
      ? "cv-cursor-grab"
      : tool === "select"
        ? "cv-cursor-default"
        : "cv-cursor-crosshair");

  return (
    <div className="cv-root" data-testid="image-editor">
      {/* Primary Toolbar */}
      <header className="cv-toolbar" role="toolbar" aria-label="Canvas tools">
        <a className="cv-brand" href="newtab.html" title="Back to TabsPlus New Tab">
          <BrandMark size={20} />
          <span>Canvas</span>
        </a>

        <div className="cv-tool-group">
          {TOOLS.map(({ id, label, key, icon: Icon }) => (
            <IconBtn
              key={id}
              label={`${label} (${key.toUpperCase()})`}
              active={tool === id}
              disabled={id === "crop" && !base}
              onClick={() => chooseTool(id)}
            >
              <Icon size={16} />
            </IconBtn>
          ))}
        </div>

        <div className="cv-tool-group cv-divider-left">
          <IconBtn label="New canvas" disabled={busy} onClick={() => requestNav("")}>
            <FilePlus2 size={16} />
          </IconBtn>
          <IconBtn
            label="Add images"
            onClick={() => inputRef.current?.click()}
            disabled={busy || loading || loadFailed}
          >
            <ImagePlus size={16} />
          </IconBtn>
          <IconBtn label="Undo" disabled={!history.length} onClick={undo}>
            <Undo2 size={16} />
          </IconBtn>
          <IconBtn label="Redo" disabled={!future.length} onClick={redo}>
            <Redo2 size={16} />
          </IconBtn>
          <IconBtn label="Duplicate selected (Cmd/Ctrl+D)" disabled={!objects.length} onClick={duplicateSelected}>
            <Copy size={16} />
          </IconBtn>
          {active && (
            <>
              <IconBtn
                label="Bring forward"
                onClick={() => commit(reorderObject(doc, active.id, "forward"))}
              >
                <ArrowUp size={16} />
              </IconBtn>
              <IconBtn
                label="Send backward"
                onClick={() => commit(reorderObject(doc, active.id, "backward"))}
              >
                <ArrowDown size={16} />
              </IconBtn>
            </>
          )}
          <IconBtn label="Delete selected" disabled={!objects.length} onClick={removeSelected}>
            <Trash2 size={16} />
          </IconBtn>
        </div>

        <div className="cv-toolbar-right">
          <IconBtn
            label="Save canvas"
            testId="editor-save"
            disabled={!saveable || busy}
            onClick={() => openExport("saved")}
          >
            <BookmarkCheck size={16} />
          </IconBtn>
          <IconBtn
            label="Download image"
            disabled={!saveable || busy}
            onClick={() => openExport("folder")}
          >
            <FolderDown size={16} />
          </IconBtn>
          <IconBtn
            label="Copy to clipboard"
            disabled={!saveable || busy}
            onClick={() => openExport("clipboard")}
          >
            <Clipboard size={16} />
          </IconBtn>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            event.currentTarget.value = "";
            void importImages(files);
          }}
        />
      </header>

      {/* Style & Properties Bar */}
      <div className="cv-subbar">
        <div role="radiogroup" aria-label="Color" className="cv-swatch-row">
          {PALETTE.map((color) => {
            const on = (active?.color ?? settings.color) === color;
            return (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`Color ${color}`}
                className={`cv-swatch ${on ? "is-selected" : ""}`}
                onClick={() => changeColor(color)}
                style={{ background: color }}
              />
            );
          })}
        </div>
        <ColorField
          label="Custom color"
          value={active?.color ?? settings.color}
          onChange={changeColor}
        />
        <div role="radiogroup" aria-label="Stroke" className="cv-stroke-row">
          {STROKES.map((width) => (
            <button
              key={width}
              type="button"
              role="radio"
              aria-checked={width === settings.width}
              aria-label={`Stroke ${width}`}
              className={`cv-stroke-btn ${width === settings.width ? "is-active" : ""}`}
              onClick={() => changeWidth(width)}
            >
              <span className="cv-stroke-dot" style={{ width: width + 2, height: width + 2 }} />
            </button>
          ))}
        </div>
        <label className="cv-label">
          <input
            type="checkbox"
            checked={doc.background === null}
            onChange={(event) =>
              updateBackground(event.target.checked ? null : settings.background ?? "#ffffff")
            }
          />
          <span>Transparent background</span>
        </label>
        {doc.background && (
          <ColorField label="Canvas color" value={doc.background} onChange={updateBackground} />
        )}
        {doc.crop && (
          <button
            type="button"
            className="p-btn ghost"
            onClick={() => {
              setCropDraft(null);
              commit({ ...doc, crop: null });
            }}
          >
            Reset crop
          </button>
        )}
        {region && (
          <button type="button" className="p-btn ghost" onClick={() => setRegion(null)}>
            Clear area
          </button>
        )}
        {status && (
          <span role="status" className="cv-status">
            {status}
          </span>
        )}
      </div>

      {!destination && error && (
        <p role="alert" className="cv-error-banner">
          {error}
        </p>
      )}

      {/* Main Infinite Canvas Stage */}
      <div
        ref={stageRef}
        data-testid="canvas-stage"
        tabIndex={0}
        aria-label="Canvas workspace"
        className={`cv-stage ${stageCursorClass}`}
        style={{ backgroundPosition: `${view.x % 18}px ${view.y % 18}px` }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => endGesture(false)}
        onPointerCancel={() => endGesture(true)}
        onLostPointerCapture={() => endGesture(true)}
        onDoubleClick={(event) => {
          if (
            busy ||
            loading ||
            loadFailed ||
            tool !== "select" ||
            (event.target instanceof Element && event.target.closest("button, [data-canvas-overlay]"))
          ) {
            return;
          }
          const point = worldAt(screenAt(event.clientX, event.clientY));
          const object = hitObject(doc, point);
          if (object && isEditable(object)) editObject(object);
          else if (!object && !base) beginText(point);
        }}
        onDragEnter={acceptImageDrag}
        onDragOver={acceptImageDrag}
        onDragLeave={acceptImageDrag}
        onDrop={(event) => {
          const files = [...event.dataTransfer.files].filter((file) => file.type.startsWith("image/"));
          if (!files.length) return;
          event.preventDefault();
          event.stopPropagation();
          void importImages(files, worldAt(screenAt(event.clientX, event.clientY)));
        }}
      >
        {saveable && (
          <div
            className={`cv-canvas-layer ${settings.checkerboard ? "cv-checkerboard" : ""}`}
            style={projected(scene)}
          >
            <canvas ref={canvasRef} data-testid="editor-canvas" className="cv-canvas" aria-label="Canvas workspace" />
          </div>
        )}

        {!saveable &&
          !loadFailed &&
          (loading ? (
            <span role="status" className="cv-loading">
              Loading canvas…
            </span>
          ) : pendingExternalImage ? (
            <div className="cv-empty-wrap">
              <div className="cv-empty-card">
                <h2>Open web image in Canvas</h2>
                <p>
                  Allow TabsPlus one-time access to{" "}
                  <strong>{(() => { try { return new URL(pendingExternalImage).hostname; } catch { return "this site"; } })()}</strong>{" "}
                  to import this image into your offline Canvas.
                </p>
                <div className="cv-empty-actions">
                  <button
                    type="button"
                    className="p-btn primary"
                    onClick={() => void loadPendingExternalImage()}
                    disabled={busy}
                  >
                    {busy ? "Loading…" : "Allow & open image"}
                  </button>
                  <button
                    type="button"
                    className="p-btn"
                    onClick={() => {
                      setPendingExternalImage(null);
                      onNavigate("");
                    }}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="cv-empty-wrap">
              <div className="cv-empty-card">
                <h2>Start a canvas</h2>
                <p>
                  Paste (⌘V / Ctrl+V) or drop an image, open a saved canvas below, or start with a rich Text box.
                </p>
                <div className="cv-empty-actions">
                  <button
                    type="button"
                    className="p-btn primary"
                    onClick={() => inputRef.current?.click()}
                    disabled={busy}
                  >
                    <ImagePlus size={15} />
                    <span>Add images</span>
                  </button>
                  <button
                    type="button"
                    className="p-btn"
                    onClick={() => beginText(worldAt(stageCenter))}
                  >
                    <Type size={15} />
                    <span>Add text</span>
                  </button>
                </div>
              </div>
            </div>
          ))}

        {/* Interactive Crop Box with 8 Handles & Rule-of-Thirds Grid */}
        {activeCrop && (
          <div
            data-testid="crop-box"
            aria-label="Move crop area"
            className={`cv-crop-box ${space ? "is-passthrough" : dragCursor ?? "cv-cursor-move"}`}
            style={projected(activeCrop)}
            onPointerDown={startCropMove}
          >
            <div className="cv-crop-border" />
            <div className="cv-crop-thirds">
              <div className="cv-third br bb" />
              <div className="cv-third br bb" />
              <div className="cv-third bb" />
              <div className="cv-third br bb" />
              <div className="cv-third br bb" />
              <div className="cv-third bb" />
              <div className="cv-third br" />
              <div className="cv-third br" />
              <div className="cv-third" />
            </div>
            {CROP_HANDLES.map((handle) => {
              const isCorner = handle.length === 2;
              const isHorizontalEdge = handle === "n" || handle === "s";
              return (
                <button
                  key={handle}
                  type="button"
                  data-testid={`crop-handle-${handle}`}
                  data-crop-handle={handle}
                  aria-label={cropHandleLabel(handle)}
                  className={`cv-crop-handle handle-${handle} ${CROP_HANDLE_CURSORS[handle]}`}
                  onPointerDown={(event) => startCropResize(handle, event)}
                >
                  <span
                    className={`cv-crop-grip ${
                      isCorner ? "is-corner" : isHorizontalEdge ? "is-horiz" : "is-vert"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}

        {!cropping && (boxDraft || region) && (
          <div className="cv-marquee" style={projected(boxDraft ?? region!)} />
        )}

        {connectionStart === PRIMARY_IMAGE && base && (
          <div className="cv-selection-box" style={projected(doc.crop ?? cropLimit)} />
        )}

        {[...liveDoc.nodes, ...liveDoc.shapes]
          .filter((object) => selected.has(object.id) || object.id === connectionStart)
          .map((object) => {
            const rect = objectBounds(object);
            if (selected.size === 1 && object.type === "text" && editing?.id !== object.id) {
              const textObject = object as Shape & { type: "text" };
              return (
                <div
                  key={object.id}
                  data-testid="text-box-frame"
                  className="cv-text-frame"
                  style={projected(rect)}
                >
                  {CROP_HANDLES.map((handle) => {
                    const isCorner = handle.length === 2;
                    const isHorizontalEdge = handle === "n" || handle === "s";
                    return (
                      <button
                        key={handle}
                        type="button"
                        data-testid={`text-handle-${handle}`}
                        data-text-handle={handle}
                        aria-label={boxHandleLabel(handle, "text box")}
                        className={`cv-crop-handle handle-${handle} ${CROP_HANDLE_CURSORS[handle]}`}
                        onPointerDown={(event) => {
                          if (event.button !== 0 || busy || editing) return;
                          event.stopPropagation();
                          event.preventDefault();
                          stageRef.current!.focus({ preventScroll: true });
                          stageRef.current!.setPointerCapture?.(event.pointerId);
                          gesture.current = {
                            type: "box-resize",
                            object: textObject,
                            handle,
                            start: worldAt(screenAt(event.clientX, event.clientY)),
                            initial: rect,
                            next: doc,
                          };
                          setDragCursor(CROP_HANDLE_CURSORS[handle]);
                        }}
                        onKeyDown={(event) => {
                          if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) return;
                          event.preventDefault();
                          const step = event.shiftKey ? 20 : 8;
                          const dx = event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0;
                          const dy = event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0;
                          const origin = cropHandlePoint(rect, handle);
                          const nextRect = resizeBox(rect, handle, { x: origin.x + dx, y: origin.y + dy }, 64, 40);
                          const existingBox = object.box ?? legacyBox(object);
                          commit(
                            replaceObject(doc, {
                              ...object,
                              points: [{ x: nextRect.x, y: nextRect.y }],
                              box: { ...existingBox, w: nextRect.w, h: nextRect.h },
                            }),
                          );
                        }}
                      >
                        <span
                          className={`cv-text-grip ${
                            isCorner ? "is-corner" : isHorizontalEdge ? "is-horiz" : "is-vert"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              );
            }
            return (
              <div key={object.id} className="cv-selection-box" style={projected(rect)}>
                {selected.size === 1 && ("rect" in object || object.type === "step") && (
                  <button
                    type="button"
                    aria-label="Resize selected object"
                    className="cv-resize-handle"
                    onPointerDown={(event) => {
                      if (event.button !== 0 || busy) return;
                      event.stopPropagation();
                      event.preventDefault();
                      stageRef.current!.setPointerCapture?.(event.pointerId);
                      gesture.current = {
                        type: "resize",
                        object,
                        start: worldAt(screenAt(event.clientX, event.clientY)),
                        next: doc,
                      };
                    }}
                    onKeyDown={(event) => {
                      if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) return;
                      event.preventDefault();
                      const by = ["ArrowRight", "ArrowDown"].includes(event.key) ? 10 : -10;
                      if (object.type === "step") {
                        commit(replaceObject(doc, { ...object, diameter: clamp(diameter + by, 12, 1600) }));
                      } else if ("rect" in object) {
                        const w = clamp(object.rect.w + by, 20, 16384);
                        const h =
                          object.type === "image"
                            ? Math.round((w * object.rect.h) / object.rect.w)
                            : clamp(object.rect.h + by, 20, 16384);
                        commit(replaceObject(doc, { ...object, rect: { ...object.rect, w, h } }));
                      }
                    }}
                  />
                )}
              </div>
            );
          })}

        {/* Floating Context Controls Bar */}
        <div className="cv-context-wrap" data-canvas-overlay>
          {(cropping ||
            tool === "step" ||
            active?.type === "step" ||
            tool === "text" ||
            active?.type === "text" ||
            editing?.type === "text" ||
            (active && isEditable(active)) ||
            tool === "connect" ||
            region) && (
            <div className="cv-context-bar">
              {cropping && (
                <>
                  <label className="cv-label">
                    <span>Crop aspect ratio</span>
                    <select
                      className="cv-field"
                      value={settings.crop}
                      onChange={(event) => changeCrop(event.target.value as CropPreset)}
                    >
                      {CROP_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {cropPresetLabel(preset)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {settings.crop === "custom" && (
                    <>
                      <NumberField
                        label="Ratio width"
                        value={settings.customRatio[0]}
                        min={1}
                        max={999}
                        onChange={(value) => changeCrop("custom", [value, settings.customRatio[1]])}
                      />
                      <NumberField
                        label="Ratio height"
                        value={settings.customRatio[1]}
                        min={1}
                        max={999}
                        onChange={(value) => changeCrop("custom", [settings.customRatio[0], value])}
                      />
                    </>
                  )}
                  <output className="cv-readout">
                    {activeCrop?.w === 0 || activeCrop?.h === 0
                      ? "–"
                      : activeCropMatchesPreset
                        ? settings.crop === "custom"
                          ? ratioLabel(...settings.customRatio)
                          : settings.crop === "original"
                            ? ratioLabel(cropLimit.w, cropLimit.h)
                            : settings.crop
                        : ratioLabel(activeCrop?.w ?? cropLimit.w, activeCrop?.h ?? cropLimit.h)}{" "}
                    · {Math.round(activeCrop?.w ?? cropLimit.w)} × {Math.round(activeCrop?.h ?? cropLimit.h)} px
                  </output>
                  <div className="cv-crop-actions">
                    <button
                      type="button"
                      className="p-btn ghost"
                      disabled={!hasPendingCrop}
                      onClick={cancelCrop}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="p-btn primary"
                      disabled={!hasPendingCrop}
                      onClick={applyCrop}
                    >
                      Apply crop
                    </button>
                  </div>
                </>
              )}

              {(tool === "text" || active?.type === "text" || editing?.type === "text") && (
                <TextBoxControls
                  value={currentBox}
                  onChange={(box, colorField) => {
                    setSettings((current) => ({ ...current, box }));
                    if (editing?.type === "text") {
                      setEditing((current) => (current?.type === "text" ? { ...current, box } : current));
                    } else if (active?.type === "text") {
                      const at = bounds(active);
                      commit(
                        replaceObject(doc, { ...active, points: [{ x: at.x, y: at.y }], box }),
                        colorField,
                      );
                    }
                  }}
                />
              )}

              {(tool === "step" || active?.type === "step") && (
                <NumberField
                  label="Number diameter (px)"
                  value={diameter}
                  min={12}
                  max={1600}
                  onChange={(size) => {
                    setSettings((current) => ({ ...current, marker: size }));
                    if (active?.type === "step") commit(replaceObject(doc, { ...active, diameter: size }));
                  }}
                />
              )}

              {active && isEditable(active) && (
                <button type="button" className="p-btn ghost" onClick={() => editObject(active)}>
                  {active.type === "section" ? "Rename section" : "Edit text"}
                </button>
              )}

              {tool === "connect" && (
                <span role="status" className="cv-readout">
                  {connectionStart ? "Choose the destination object." : "Choose the first object."}
                </span>
              )}

              {region && (
                <output className="cv-readout">
                  Selected area · {Math.round(region.w)} × {Math.round(region.h)} px
                </output>
              )}
            </div>
          )}

          {active &&
            doc.connections.some((edge) => edge.to === active.id || edge.from === active.id) && (
              <div className="cv-context-bar">
                {doc.connections
                  .filter((edge) => edge.to === active.id || edge.from === active.id)
                  .map((edge) => {
                    const otherNode = doc.nodes.find(
                      (node) => node.id === (edge.from === active.id ? edge.to : edge.from),
                    );
                    const otherShape = doc.shapes.find(
                      (shape) => shape.id === (edge.from === active.id ? edge.to : edge.from),
                    );
                    const otherName =
                      otherNode && "text" in otherNode
                        ? otherNode.text
                        : otherShape?.text || "Original image area";
                    return (
                      <IconBtn
                        key={edge.id}
                        label={`Remove connection to ${otherName}`}
                        onClick={() =>
                          commit({
                            ...doc,
                            connections: doc.connections.filter((candidate) => candidate.id !== edge.id),
                          })
                        }
                      >
                        <Unlink2 size={15} />
                      </IconBtn>
                    );
                  })}
              </div>
            )}
        </div>

        {/* Zoom & View Controls */}
        <div className="cv-zoom-bar" aria-label="Canvas view" role="toolbar" data-canvas-overlay>
          <IconBtn
            label="Show transparency grid"
            active={settings.checkerboard}
            onClick={() =>
              setSettings((current) => ({ ...current, checkerboard: !current.checkerboard }))
            }
          >
            <Grid2x2 size={15} />
          </IconBtn>
          <IconBtn label="Zoom out (−)" onClick={() => zoomAt(0.8, stageCenter)}>
            <Minus size={15} />
          </IconBtn>
          <button
            type="button"
            aria-label="Actual size (0)"
            className="cv-zoom-pct"
            onClick={() => fit(board, 1)}
          >
            {Math.round(view.zoom * 100)}%
          </button>
          <IconBtn label="Zoom in (+)" onClick={() => zoomAt(1.25, stageCenter)}>
            <Plus size={15} />
          </IconBtn>
          <IconBtn label="Fit canvas (Shift+1)" onClick={() => fit(board, undefined, 24)}>
            <Maximize size={15} />
          </IconBtn>
          <IconBtn label="Fit selection (Shift+2)" onClick={selectedFit} disabled={!selection}>
            <Focus size={15} />
          </IconBtn>
        </div>
      </div>

      {/* Saved Canvases Gallery Strip */}
      {savedList.length > 0 && (
        <section className="cv-saved-strip" aria-label="Saved canvases">
          <div className="cv-saved-head">
            <strong>Saved canvases ({savedList.length})</strong>
            <span>Stored offline in TabsPlus</span>
          </div>
          <div className="cv-saved-list" data-testid="saved-canvases-strip">
            {savedList.map((item) => (
              <SavedCanvasThumb
                key={item.id}
                item={item}
                selected={savedId === item.id}
                onOpen={() => requestNav(`?id=${encodeURIComponent(item.id)}`)}
                onDuplicate={() => {
                  void duplicateCanvasRecord(item.id).then((copy) => {
                    refreshSavedList();
                    if (copy) setStatus(`Duplicated "${item.title}".`);
                  });
                }}
                onDelete={() => {
                  void deleteCanvasRecord(item.id).then(() => {
                    if (savedId === item.id) setSavedId(null);
                    refreshSavedList();
                    setStatus(`Deleted "${item.title}".`);
                  });
                }}
              />
            ))}
          </div>
        </section>
      )}

      {/* Rich Text / Section Editor */}
      {editing && editing.type === "text" && (
        <RichTextObjectDialog
          object={editing}
          close={() => setEditing(null)}
          onChangeBox={(box) => {
            setSettings((current) => ({ ...current, box }));
            setEditing((current) => (current?.type === "text" ? { ...current, box } : current));
          }}
          onSave={(object) => {
            commit(replaceObject(doc, object));
            setEditing(null);
            setSelected(new Set([object.id]));
            setTool("select");
          }}
        />
      )}
      {editing && editing.type === "section" && (
        <SectionDialog
          object={editing}
          close={() => setEditing(null)}
          onSave={(object) => {
            commit(replaceObject(doc, object));
            setEditing(null);
            setSelected(new Set([object.id]));
            setTool("select");
          }}
        />
      )}

      {/* Export / Save / Copy Dialog */}
      {destination && (
        <ExportDialog
          destination={destination}
          regions={exportRegions}
          settings={settings.export}
          keepEditable={keepEditable}
          setKeepEditable={setKeepEditable}
          busy={busy}
          error={error}
          setSettings={(value) => setSettings((current) => ({ ...current, export: value }))}
          exportName={
            destination === "folder" || (destination === "saved" && (!savedId || !keepEditable))
              ? title
              : undefined
          }
          onNameChange={setTitle}
          renderPreview={(canvas, area, w, h, matte) =>
            paintCanvas(canvas, base?.image ?? null, doc, decodedImages, area, { w, h, matte })
          }
          close={() => {
            setDestination(null);
            setError(null);
          }}
          onExport={(rect, w, h) => void exportImage(rect, w, h)}
        />
      )}

      {/* Unsaved Changes Confirmation */}
      {pendingNav !== null && (
        <div
          className="cv-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Discard unsaved Canvas edits?"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPendingNav(null);
          }}
        >
          <div className="cv-modal-card">
            <h2 className="cv-modal-title">Discard unsaved Canvas edits?</h2>
            <p className="cv-modal-desc">
              You have unsaved changes on this canvas. Save first if you want to keep them.
            </p>
            <div className="cv-modal-footer">
              <button type="button" className="p-btn" onClick={() => setPendingNav(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="p-btn danger"
                onClick={() => {
                  const target = pendingNav;
                  setPendingNav(null);
                  onNavigate(target);
                }}
              >
                Discard edits
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function useLastTool() {
  const [tool, update] = React.useState<Tool>(() => {
    try {
      const value = localStorage.getItem("tabsplus.canvas.tool");
      if (value === "card") return "text";
      if (TOOLS.some(({ id }) => id === value)) return value as Tool;
    } catch {
      // storage unavailable
    }
    return "arrow";
  });
  const setTool = (value: Tool) => {
    update(value);
    try {
      localStorage.setItem("tabsplus.canvas.tool", value);
    } catch {
      // storage unavailable
    }
  };
  return [tool, setTool] as const;
}

function acceptImageDrag(event: React.DragEvent) {
  if (![...event.dataTransfer.items].some((item) => item.kind === "file" && item.type.startsWith("image/"))) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function hexToRgba(hex: string, opacityPct: number): string {
  const parts = hex.match(/[\da-f]{2}/gi)?.map((part) => parseInt(part, 16));
  if (!parts || parts.length < 3) return "transparent";
  return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${clamp(opacityPct, 0, 100) / 100})`;
}

function RichTextObjectDialog({
  object,
  onChangeBox,
  onSave,
  close,
}: {
  object: Shape & { type: "text" };
  onChangeBox: (box: TextBox) => void;
  onSave: (object: Shape & { type: "text" }) => void;
  close: () => void;
}) {
  const [richDoc, setRichDoc] = React.useState<RichTextDoc>(() =>
    ensureRichDoc(object.richDoc, object.text ?? ""),
  );
  const [plainText, setPlainText] = React.useState(() =>
    object.text ?? richDocToPlainText(ensureRichDoc(object.richDoc, "")),
  );
  const box = object.box ?? DEFAULT_BOX;

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const handleSave = () => {
    const trimmed = plainText.trim();
    if (!trimmed) return;
    onSave({
      ...object,
      text: trimmed,
      richDoc,
      box,
    });
  };

  return (
    <div
      className="cv-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Edit text"
      data-testid="canvas-text-editor-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="cv-modal-card cv-rich-modal-card">
        <div className="cv-rich-modal-head">
          <h2 className="cv-modal-title">Text</h2>
          <span className="cv-rich-modal-hint">⌘/Ctrl + Enter to apply</span>
        </div>

        <div className="cv-rich-modal-controls">
          <TextBoxControls value={box} onChange={onChangeBox} />
        </div>

        <div
          className="cv-rich-preview-frame"
          data-testid="canvas-text-preview-box"
          style={{
            background: box.opacity > 0 ? hexToRgba(box.background, box.opacity) : "transparent",
            border:
              box.borderWidth > 0
                ? `${box.borderWidth}px solid ${box.border}`
                : "1px dashed var(--border-strong)",
            borderRadius: `${box.borderRadius ?? 10}px`,
          }}
        >
          <RichTextEditor
            doc={richDoc}
            onChange={(nextDoc, nextPlain) => {
              setRichDoc(nextDoc);
              setPlainText(nextPlain);
            }}
            fontFamily={box.fontFamily ?? DEFAULT_FONT_ID}
            fontSize={box.fontSize}
            textColor={object.color}
            padding={box.padding ?? 16}
            placeholder="Write text, headings, lists, or checklists…"
            autoFocus
            showToolbar
            ariaLabel="Canvas rich text editor"
            onSubmitShortcut={handleSave}
          />
        </div>

        <div className="cv-modal-footer">
          <button type="button" className="p-btn" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="p-btn primary"
            disabled={!plainText.trim()}
            onClick={handleSave}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

function SectionDialog({
  object,
  onSave,
  close,
}: {
  object: CanvasNode & { type: "section" };
  onSave: (object: CanvasNode & { type: "section" }) => void;
  close: () => void;
}) {
  const [text, setText] = React.useState(object.text ?? "");

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div
      className="cv-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Section name"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="cv-modal-card">
        <h2 className="cv-modal-title">Section name</h2>
        <form
          className="cv-dialog-fields"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) onSave({ ...object, text: text.trim() });
          }}
        >
          <input
            className="cv-field"
            autoFocus
            aria-label="Section name"
            maxLength={200}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="cv-modal-footer">
            <button type="button" className="p-btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="p-btn primary" disabled={!text.trim()}>
              Apply
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SavedCanvasThumb({
  item,
  selected,
  onOpen,
  onDuplicate,
  onDelete,
}: {
  item: SavedCanvasSummary;
  selected: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    const objectUrl = URL.createObjectURL(item.previewBlob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [item.previewBlob]);

  return (
    <div className={`cv-saved-card ${selected ? "is-selected" : ""}`}>
      <button type="button" className="cv-saved-open" onClick={onOpen} title={`Open ${item.title}`}>
        <div className="cv-saved-thumb">
          {url && <img src={url} alt="" />}
        </div>
        <div className="cv-saved-meta">
          <strong>{item.title}</strong>
          <small>
            {item.width}×{item.height} · {item.editable ? "Layers" : "Flat"}
          </small>
        </div>
      </button>
      <div className="cv-saved-actions">
        <button
          type="button"
          className="cv-mini-btn"
          aria-label={`Duplicate ${item.title}`}
          title="Duplicate"
          onClick={onDuplicate}
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          className="cv-mini-btn danger"
          aria-label={`Delete ${item.title}`}
          title="Delete"
          onClick={onDelete}
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}
