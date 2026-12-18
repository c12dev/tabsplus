import { DEFAULT_FONT_ID } from "../rich-text/fonts";
import { plainTextToRichDoc } from "../rich-text/tiptap-utils";
import {
  arrowHead,
  bounds,
  contrastingInk,
  drawBoxText,
  drawShape,
  move,
  normRect,
  parseDoc,
  validRect,
  type EditorDoc,
  type Pt,
  type Rect,
  type Shape,
} from "./imageEditor";

interface NodeBase {
  id: string;
  rect: Rect;
  color: string;
}

export type CanvasNode =
  | (NodeBase & { type: "image"; asset: string })
  | (NodeBase & { type: "card" | "section"; text: string });

export interface Connection {
  id: string;
  from: string;
  to: string;
  color: string;
  width: number;
}

export interface CanvasDoc extends EditorDoc {
  nodes: CanvasNode[];
  connections: Connection[];
  background: string | null;
  base?: string;
}

export type CanvasObject = CanvasNode | Shape;
export type ImageMap = ReadonlyMap<string, HTMLImageElement>;
export type ExportFormat = "png" | "jpeg" | "webp";

export const EMPTY_CANVAS: CanvasDoc = {
  version: 1,
  shapes: [],
  crop: null,
  nodes: [],
  connections: [],
  background: null,
};
export const EMPTY_BOUNDS: Rect = { x: 0, y: 0, w: 900, h: 600 };
export const PRIMARY_IMAGE = "$original";
export const MAX_EXPORT_EDGE = 16384;
export const MAX_EXPORT_PIXELS = 32_000_000;
export const MAX_PREVIEW_BYTES = 24 * 1048576;
const MAX_PREVIEW_EDGE = 6144;
const MAX_PREVIEW_PIXELS = 16_000_000;

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const contains = (r: Rect, p: Pt) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
export const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const objectBounds = (object: CanvasObject): Rect => ("rect" in object ? object.rect : bounds(object));
export const imageBounds = (image: HTMLImageElement): Rect => ({
  x: 0,
  y: 0,
  w: image.naturalWidth,
  h: image.naturalHeight,
});

export function union(rects: Rect[]) {
  if (!rects.length) return EMPTY_BOUNDS;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return {
    x: Math.floor(left),
    y: Math.floor(top),
    w: Math.max(1, Math.ceil(right) - Math.floor(left)),
    h: Math.max(1, Math.ceil(bottom) - Math.floor(top)),
  };
}

export function sceneBounds(
  image: HTMLImageElement | null,
  doc: CanvasDoc,
  draft?: Shape | null,
  revealCrop = false,
) {
  const rects = [
    ...(image ? [!revealCrop && doc.crop ? doc.crop : imageBounds(image)] : []),
    ...doc.nodes.map(objectBounds),
    ...doc.shapes.map(objectBounds),
    ...(draft ? [bounds(draft)] : []),
  ];
  return union(rects);
}

/**
 * Migrate a legacy Text Card (`type: "card"` or `"text-card"`) into a unified
 * Canvas Text shape, preserving its ID (for connections), bounds, color, and copy.
 */
export function migrateLegacyCardToTextShape(node: {
  id: string;
  color: string;
  rect: Rect;
  text: string;
}): Shape {
  return {
    id: node.id,
    type: "text",
    color: contrastingInk(node.color),
    width: 4,
    points: [{ x: node.rect.x, y: node.rect.y }],
    text: node.text,
    richDoc: plainTextToRichDoc(node.text),
    box: {
      w: node.rect.w,
      h: node.rect.h,
      fontSize: 24,
      background: node.color,
      opacity: 100,
      border: node.color,
      borderWidth: 0,
      padding: 12,
      fontFamily: DEFAULT_FONT_ID,
      borderRadius: 10,
    },
  };
}

export function parseCanvas(json: string | null): CanvasDoc {
  const raw = json ? safeJson(json) : null;
  if (raw?.version !== 1) return { ...EMPTY_CANVAS };
  const baseDoc = parseDoc(raw);
  const nodes: CanvasNode[] = [];
  const migratedTextShapes: Shape[] = [];

  if (Array.isArray(raw?.nodes)) {
    for (const candidate of raw.nodes) {
      if (!candidate || typeof candidate !== "object") continue;
      if (
        (candidate.type === "card" || candidate.type === "text-card") &&
        typeof candidate.id === "string" &&
        typeof candidate.color === "string" &&
        typeof candidate.text === "string" &&
        validRect(candidate.rect)
      ) {
        migratedTextShapes.push(migrateLegacyCardToTextShape(candidate));
      } else if (isCanvasNode(candidate)) {
        nodes.push(candidate);
      }
    }
  }

  return {
    ...baseDoc,
    shapes: [...migratedTextShapes, ...baseDoc.shapes],
    nodes,
    connections: Array.isArray(raw?.connections) ? raw.connections.filter(isConnection) : [],
    background:
      typeof raw?.background === "string" && /^#[\da-f]{6}$/i.test(raw.background)
        ? raw.background
        : null,
    ...(typeof raw?.base === "string" && SAVED_ASSET.test(raw.base) ? { base: raw.base } : {}),
  };
}

const SAVED_ASSET = /^[0-9a-f]{10}-[\w.\- ]{1,100}$/;

function safeJson(json: string) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function isCanvasNode(node: CanvasNode): boolean {
  if (!node || typeof node.id !== "string" || typeof node.color !== "string" || !validRect(node.rect)) {
    return false;
  }
  return node.type === "image"
    ? typeof node.asset === "string" && /^canvas-[\w-]+(?:\.[\w-]+)?$/.test(node.asset)
    : node.type === "section" && typeof node.text === "string";
}

function isConnection(edge: Connection): boolean {
  return (
    !!edge &&
    [edge.id, edge.from, edge.to, edge.color].every((value) => typeof value === "string") &&
    Number.isFinite(edge.width) &&
    edge.width > 0
  );
}

export function hitObject(doc: CanvasDoc, point: Pt): CanvasObject | undefined {
  return [
    ...doc.nodes.filter((node) => node.type === "section"),
    ...doc.nodes.filter((node) => node.type !== "section"),
    ...doc.shapes,
  ]
    .reverse()
    .find((object) => contains(objectBounds(object), point));
}

export function moveObjects(
  doc: CanvasDoc,
  selected: ReadonlySet<string>,
  dx: number,
  dy: number,
): CanvasDoc {
  const sections = doc.nodes.filter((node) => node.type === "section" && selected.has(node.id));
  const moves = (object: CanvasObject) =>
    selected.has(object.id) ||
    sections.some((section) => contains(section.rect, center(objectBounds(object))));
  return {
    ...doc,
    nodes: doc.nodes.map((node) =>
      moves(node) ? { ...node, rect: { ...node.rect, x: node.rect.x + dx, y: node.rect.y + dy } } : node,
    ),
    shapes: doc.shapes.map((shape) => (moves(shape) ? move(shape, dx, dy) : shape)),
  };
}

export function duplicateObjects(
  doc: CanvasDoc,
  selected: ReadonlySet<string>,
  offset = 24,
  idGen: () => string = () => crypto.randomUUID(),
): { doc: CanvasDoc; ids: Set<string> } {
  const newIds = new Set<string>();
  const idMap = new Map<string, string>();
  const extraNodes: CanvasNode[] = [];
  const extraShapes: Shape[] = [];

  for (const node of doc.nodes) {
    if (!selected.has(node.id)) continue;
    const id = idGen();
    idMap.set(node.id, id);
    newIds.add(id);
    extraNodes.push({
      ...node,
      id,
      rect: { ...node.rect, x: node.rect.x + offset, y: node.rect.y + offset },
    });
  }

  for (const shape of doc.shapes) {
    if (!selected.has(shape.id)) continue;
    const id = idGen();
    idMap.set(shape.id, id);
    newIds.add(id);
    extraShapes.push({
      ...move(shape, offset, offset),
      id,
    });
  }

  const extraConnections: Connection[] = [];
  for (const edge of doc.connections) {
    const from = idMap.get(edge.from);
    const to = idMap.get(edge.to);
    if (from && to) {
      extraConnections.push({ ...edge, id: idGen(), from, to });
    }
  }

  return {
    doc: {
      ...doc,
      nodes: [...doc.nodes, ...extraNodes],
      shapes: [...doc.shapes, ...extraShapes],
      connections: [...doc.connections, ...extraConnections],
    },
    ids: newIds,
  };
}

export function reorderObject(
  doc: CanvasDoc,
  id: string,
  direction: "forward" | "backward",
): CanvasDoc {
  const shapeIndex = doc.shapes.findIndex((s) => s.id === id);
  if (shapeIndex !== -1) {
    const swap = direction === "forward" ? shapeIndex + 1 : shapeIndex - 1;
    if (swap < 0 || swap >= doc.shapes.length) return doc;
    const shapes = [...doc.shapes];
    [shapes[shapeIndex], shapes[swap]] = [shapes[swap], shapes[shapeIndex]];
    return { ...doc, shapes };
  }
  const nodeIndex = doc.nodes.findIndex((n) => n.id === id);
  if (nodeIndex !== -1) {
    const swap = direction === "forward" ? nodeIndex + 1 : nodeIndex - 1;
    if (swap < 0 || swap >= doc.nodes.length) return doc;
    const nodes = [...doc.nodes];
    [nodes[nodeIndex], nodes[swap]] = [nodes[swap], nodes[nodeIndex]];
    return { ...doc, nodes };
  }
  return doc;
}

export type CropHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const CROP_HANDLES: readonly CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/**
 * Crop-style 8-handle direct manipulation for Text boxes (and boxes on the infinite canvas).
 */
export function resizeBox(
  rect: Rect,
  handle: CropHandle,
  point: Pt,
  minW = 64,
  minH = 40,
  maxSize = 16384,
): Rect {
  let l = rect.x;
  let t = rect.y;
  let r = rect.x + rect.w;
  let b = rect.y + rect.h;

  if (handle.includes("w")) {
    l = clamp(point.x, r - maxSize, r - minW);
  }
  if (handle.includes("e")) {
    r = clamp(point.x, l + minW, l + maxSize);
  }
  if (handle.includes("n")) {
    t = clamp(point.y, b - maxSize, b - minH);
  }
  if (handle.includes("s")) {
    b = clamp(point.y, t + minH, t + maxSize);
  }

  return {
    x: Math.round(l),
    y: Math.round(t),
    w: Math.max(minW, Math.round(r - l)),
    h: Math.max(minH, Math.round(b - t)),
  };
}

export function rectsEqual(a: Rect | null, b: Rect | null, epsilon = 1e-3): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.x - b.x) <= epsilon &&
    Math.abs(a.y - b.y) <= epsilon &&
    Math.abs(a.w - b.w) <= epsilon &&
    Math.abs(a.h - b.h) <= epsilon
  );
}

export function cropRect(start: Pt, end: Pt, ratio: number | null, limit: Rect) {
  const x = clamp(start.x, limit.x, limit.x + limit.w);
  const y = clamp(start.y, limit.y, limit.y + limit.h);
  const dx = clamp(end.x, limit.x, limit.x + limit.w) - x;
  const dy = clamp(end.y, limit.y, limit.y + limit.h) - y;
  if (!ratio) return normRect({ x, y }, { x: x + dx, y: y + dy });
  const roomX = dx < 0 ? x - limit.x : limit.x + limit.w - x;
  const roomY = dy < 0 ? y - limit.y : limit.y + limit.h - y;
  const w = Math.min(Math.max(Math.abs(dx), Math.abs(dy) * ratio), roomX, roomY * ratio);
  return normRect({ x, y }, { x: x + (dx < 0 ? -w : w), y: y + (dy < 0 ? -w / ratio : w / ratio) });
}

export function moveCrop(rect: Rect, dx: number, dy: number, limit: Rect): Rect {
  const w = Math.min(rect.w, limit.w);
  const h = Math.min(rect.h, limit.h);
  return {
    x: clamp(rect.x + dx, limit.x, limit.x + limit.w - w),
    y: clamp(rect.y + dy, limit.y, limit.y + limit.h - h),
    w,
    h,
  };
}

export function resizeCrop(
  rect: Rect,
  handle: CropHandle,
  point: Pt,
  ratio: number | null,
  limit: Rect,
  minSize = 8,
): Rect {
  const minX = limit.x;
  const minY = limit.y;
  const maxX = limit.x + limit.w;
  const maxY = limit.y + limit.h;
  const left = clamp(rect.x, minX, maxX);
  const top = clamp(rect.y, minY, maxY);
  const right = clamp(rect.x + rect.w, left, maxX);
  const bottom = clamp(rect.y + rect.h, top, maxY);
  const px = clamp(point.x, minX, maxX);
  const py = clamp(point.y, minY, maxY);

  if (!ratio) {
    const minW = Math.min(minSize, limit.w);
    const minH = Math.min(minSize, limit.h);
    let l = left;
    let t = top;
    let r = right;
    let b = bottom;
    if (handle.includes("w")) l = clamp(px, minX, r - minW);
    if (handle.includes("e")) r = clamp(px, l + minW, maxX);
    if (handle.includes("n")) t = clamp(py, minY, b - minH);
    if (handle.includes("s")) b = clamp(py, t + minH, maxY);
    return { x: l, y: t, w: r - l, h: b - t };
  }

  const maxLimitW = Math.min(limit.w, limit.h * ratio);
  const minW = Math.min(maxLimitW, Math.max(minSize, minSize * ratio));
  const minH = minW / ratio;

  if (handle === "e" || handle === "w") {
    const ax = handle === "e" ? left : right;
    const roomX = handle === "e" ? maxX - left : right - minX;
    const rawW = handle === "e" ? Math.max(0, px - ax) : Math.max(0, ax - px);
    const maxW = Math.min(roomX, limit.h * ratio);
    const w = clamp(rawW, Math.min(minW, maxW), maxW);
    const h = w / ratio;
    const cy = (top + bottom) / 2;
    return {
      x: handle === "e" ? ax : ax - w,
      y: clamp(cy - h / 2, minY, maxY - h),
      w,
      h,
    };
  }

  if (handle === "n" || handle === "s") {
    const ay = handle === "s" ? top : bottom;
    const roomY = handle === "s" ? maxY - top : bottom - minY;
    const rawH = handle === "s" ? Math.max(0, py - ay) : Math.max(0, ay - py);
    const maxH = Math.min(roomY, limit.w / ratio);
    const h = clamp(rawH, Math.min(minH, maxH), maxH);
    const w = h * ratio;
    const cx = (left + right) / 2;
    return {
      x: clamp(cx - w / 2, minX, maxX - w),
      y: handle === "s" ? ay : ay - h,
      w,
      h,
    };
  }

  const dirX = handle.includes("e") ? 1 : -1;
  const dirY = handle.includes("s") ? 1 : -1;
  const ax = dirX > 0 ? left : right;
  const ay = dirY > 0 ? top : bottom;
  const roomX = dirX > 0 ? maxX - left : right - minX;
  const roomY = dirY > 0 ? maxY - top : bottom - minY;
  const rawW = Math.max(0, (px - ax) * dirX);
  const rawH = Math.max(0, (py - ay) * dirY);
  const dw = Math.abs(rawW - rect.w);
  const dh = Math.abs(rawH - rect.h);
  const targetW = dw * rect.h >= dh * rect.w ? rawW : rawH * ratio;
  const maxW = Math.min(roomX, roomY * ratio);
  const w = clamp(targetW, Math.min(minW, maxW), maxW);
  const h = w / ratio;
  return {
    x: dirX > 0 ? ax : ax - w,
    y: dirY > 0 ? ay : ay - h,
    w,
    h,
  };
}

export function fitCrop(region: Rect, ratio: number | null): Rect {
  if (!ratio) return region;
  const w = Math.min(region.w, region.h * ratio);
  const h = w / ratio;
  return { x: region.x + (region.w - w) / 2, y: region.y + (region.h - h) / 2, w, h };
}

export function ratioLabel(w: number, h: number) {
  let a = Math.round(w);
  let b = Math.round(h);
  while (b) [a, b] = [b, a % b];
  return a && w > 0 && h > 0 ? `${Math.round(w) / a}:${Math.round(h) / a}` : "–";
}

function drawNode(ctx: CanvasRenderingContext2D, node: CanvasNode, images: ImageMap) {
  const { x, y, w, h } = node.rect;
  if (node.type === "image") {
    const image = images.get(node.asset);
    if (image) ctx.drawImage(image, x, y, w, h);
    return;
  }
  ctx.save();
  ctx.fillStyle = node.color;
  if (node.type === "section") {
    ctx.lineWidth = 2;
    ctx.strokeStyle = node.color;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
    const titleWidth = Math.min(w - 8, node.text.length * 10 + 28);
    ctx.fillRect(x + 4, y + 4, Math.max(0, titleWidth), Math.min(h - 4, 29));
    ctx.fillStyle = "#ffffff";
    drawBoxText(ctx, node.text, { x: x + 4, y: y + 4, w: titleWidth, h: 29 }, 16, 5);
  } else {
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = contrastingInk(node.color);
    drawBoxText(ctx, node.text, node.rect, 24, 12);
  }
  ctx.restore();
}

function edgePoint(rect: Rect, target: Pt): Pt {
  const origin = center(rect);
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const scale = Math.max(Math.abs(dx) / (rect.w / 2), Math.abs(dy) / (rect.h / 2));
  return scale ? { x: origin.x + dx / scale, y: origin.y + dy / scale } : origin;
}

function drawConnections(ctx: CanvasRenderingContext2D, doc: CanvasDoc, primary: Rect | null) {
  const byId = new Map<string, Rect>(doc.nodes.map((node) => [node.id, node.rect]));
  for (const shape of doc.shapes) {
    if (shape.type === "text") byId.set(shape.id, bounds(shape));
  }
  if (primary) byId.set(PRIMARY_IMAGE, primary);
  for (const edge of doc.connections) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    const a = edgePoint(from, center(to));
    const b = edgePoint(to, center(from));
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = edge.color;
    ctx.lineWidth = edge.width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    arrowHead(ctx, a, b, edge.width);
    ctx.restore();
  }
}

// Sample the composed image so a pixelation mark works over every image card.
// Opaque redactions are drawn after all sampling and can never be painted over.
function drawPixelation(ctx: CanvasRenderingContext2D, shape: Shape) {
  if (shape.points.length < 2) return;
  const r = normRect(shape.points[0], shape.points[1]);
  if (r.w < 2 || r.h < 2) return;
  const block = Math.max(8, shape.width * 4);
  const small = document.createElement("canvas");
  small.width = clamp(Math.round(r.w / block), 1, 512);
  small.height = clamp(Math.round(r.h / block), 1, 512);
  const m = ctx.getTransform();
  small
    .getContext("2d")!
    .drawImage(
      ctx.canvas,
      r.x * m.a + m.e,
      r.y * m.d + m.f,
      r.w * m.a,
      r.h * m.d,
      0,
      0,
      small.width,
      small.height,
    );
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(r.x, r.y, r.w, r.h);
  ctx.drawImage(small, r.x, r.y, r.w, r.h);
  ctx.restore();
}

export function paintCanvas(
  output: HTMLCanvasElement,
  image: HTMLImageElement | null,
  doc: CanvasDoc,
  images: ImageMap,
  region: Rect,
  options: { w: number; h: number; draft?: Shape | null; matte?: string; revealCrop?: boolean },
) {
  if (output.width !== options.w) output.width = options.w;
  if (output.height !== options.h) output.height = options.h;
  const ctx = output.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering is unavailable.");
  ctx.resetTransform();
  ctx.clearRect(0, 0, output.width, output.height);
  const sx = output.width / region.w;
  const sy = output.height / region.h;
  ctx.setTransform(sx, 0, 0, sy, -region.x * sx, -region.y * sy);
  ctx.imageSmoothingQuality = "high";
  if (doc.background) {
    ctx.fillStyle = doc.background;
    ctx.fillRect(region.x, region.y, region.w, region.h);
  }
  if (image) {
    ctx.save();
    if (doc.crop && !options.revealCrop) {
      ctx.beginPath();
      ctx.rect(doc.crop.x, doc.crop.y, doc.crop.w, doc.crop.h);
      ctx.clip();
    }
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  }
  drawConnections(ctx, doc, image ? doc.crop ?? imageBounds(image) : null);
  for (const node of doc.nodes) if (node.type !== "section") drawNode(ctx, node, images);
  for (const node of doc.nodes) if (node.type === "section") drawNode(ctx, node, images);
  const shapes = options.draft ? [...doc.shapes, options.draft] : doc.shapes;
  for (const shape of shapes) {
    if (shape.type === "pixelate") drawPixelation(ctx, shape);
    else if (shape.type !== "redact") drawShape(ctx, shape);
  }
  for (const shape of shapes) if (shape.type === "redact") drawShape(ctx, shape);
  if (options.matte) {
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = options.matte;
    ctx.fillRect(region.x, region.y, region.w, region.h);
    ctx.globalCompositeOperation = "source-over";
  }
  ctx.resetTransform();
}

export function previewSize(region: Rect, zoom: number) {
  const scale = Math.min(
    Math.max(1, zoom),
    MAX_PREVIEW_EDGE / Math.max(region.w, region.h),
    Math.sqrt(MAX_PREVIEW_PIXELS / (region.w * region.h)),
  );
  return { w: Math.max(1, Math.round(region.w * scale)), h: Math.max(1, Math.round(region.h * scale)) };
}

export async function renderCanvasPreview(
  region: Rect,
  render: (w: number, h: number) => Promise<Blob>,
) {
  let scale = Math.min(
    1,
    MAX_EXPORT_EDGE / Math.max(region.w, region.h),
    Math.sqrt(MAX_EXPORT_PIXELS / (region.w * region.h)),
  );
  for (;;) {
    const w = Math.max(1, Math.round(region.w * scale));
    const h = Math.max(1, Math.round(region.h * scale));
    const blob = await render(w, h);
    if (blob.size <= MAX_PREVIEW_BYTES || Math.max(w, h) <= 1024) return { blob, w, h };
    scale *= 0.7;
  }
}

export function canvasToImage(canvas: HTMLCanvasElement, format: ExportFormat, quality: number) {
  const mime = `image/${format}`;
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.type === mime ? resolve(blob) : reject(new Error("The image could not be rendered.")),
      mime,
      quality / 100,
    ),
  );
}
