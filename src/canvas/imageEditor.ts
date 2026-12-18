/**
 * Pure model and drawing for the TabsPlus Canvas image editor.
 * Shapes are vector records in image pixel coordinates; the original image is
 * never modified, so an edit can be reopened from its saved layers.
 */

import { drawRichText } from "../rich-text/canvas-rich-render";
import { DEFAULT_FONT_ID } from "../rich-text/fonts";
import {
  ensureRichDoc,
  isValidRichDoc,
  plainTextToRichDoc,
  richDocToPlainText,
  type RichTextDoc,
} from "../rich-text/tiptap-utils";

export type Tool =
  | "select"
  | "pen"
  | "highlighter"
  | "arrow"
  | "line"
  | "rect"
  | "ellipse"
  | "text"
  | "step"
  | "redact"
  | "pixelate"
  | "crop";

export interface Pt {
  x: number;
  y: number;
}

export interface TextBox {
  w: number;
  h: number;
  fontSize: number;
  background: string;
  opacity: number;
  border: string;
  borderWidth: number;
  padding?: number;
  fontFamily?: string;
  borderRadius?: number;
}

export interface Shape {
  id: string;
  type: Exclude<Tool, "select" | "crop">;
  color: string;
  width: number;
  points: Pt[]; // pen and highlighter: the path; others: [start, end]
  text?: string;
  richDoc?: RichTextDoc;
  n?: number; // numbered step
  diameter?: number;
  box?: TextBox;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EditorDoc {
  version: 1;
  shapes: Shape[];
  crop: Rect | null;
}

export function normRect(a: Pt, b: Pt): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export function bounds(s: Shape): Rect {
  if (s.type === "text") {
    const p = s.points[0];
    if (s.box) return { ...p, w: s.box.w, h: s.box.h };
    const size = textSize(s.width);
    return {
      x: p.x,
      y: p.y - size,
      w: Math.max(20, (s.text ?? "").length * size * 0.56),
      h: size * 1.3,
    };
  }
  if (s.type === "step") {
    const p = s.points[0];
    const r = (s.diameter ?? stepRadius(s.width) * 2) / 2;
    return { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 };
  }
  const xs = s.points.map((p) => p.x);
  const ys = s.points.map((p) => p.y);
  const pad =
    s.type === "highlighter"
      ? s.width * 2.5
      : s.type === "arrow"
        ? Math.max(12, s.width * 4)
        : s.width;
  return {
    x: Math.min(...xs) - pad,
    y: Math.min(...ys) - pad,
    w: Math.max(...xs) - Math.min(...xs) + pad * 2,
    h: Math.max(...ys) - Math.min(...ys) + pad * 2,
  };
}

export function move(s: Shape, dx: number, dy: number): Shape {
  return { ...s, points: s.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
}

export const textSize = (w: number) => Math.max(14, w * 6);
export const stepRadius = (w: number) => Math.max(12, w * 4.5);

export function contrastingInk(hex: string): string {
  const parts = hex.match(/[\da-f]{2}/gi)?.map((part) => parseInt(part, 16)) ?? [0, 0, 0];
  const luminance = parts[0] * 0.2126 + parts[1] * 0.7152 + parts[2] * 0.0722;
  return luminance > 145 ? "#0a2540" : "#ffffff";
}

export function arrowHead(ctx: CanvasRenderingContext2D, from: Pt, to: Pt, width: number) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const len = Math.max(12, width * 4);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - len * Math.cos(angle - Math.PI / 7),
    to.y - len * Math.sin(angle - Math.PI / 7),
  );
  ctx.lineTo(
    to.x - len * Math.cos(angle + Math.PI / 7),
    to.y - len * Math.sin(angle + Math.PI / 7),
  );
  ctx.closePath();
  ctx.fill();
}

export function drawBoxText(
  ctx: CanvasRenderingContext2D,
  text: string,
  rect: Rect,
  size: number,
  padding: number,
) {
  const { x, y, w, h } = rect;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.font = `600 ${size}px "Avenir Next", "Segoe UI", -apple-system, sans-serif`;
  ctx.textBaseline = "top";
  const maxWidth = Math.max(1, w - padding * 2);
  const leading = size * 1.24;
  let top = y + padding;
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (ctx.measureText(line + word).width > maxWidth && line) {
        ctx.fillText(line.trimEnd(), x + padding, top);
        top += leading;
        line = "";
      }
      if (ctx.measureText(word).width > maxWidth) {
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > maxWidth) {
            ctx.fillText(line, x + padding, top);
            top += leading;
            line = "";
          }
          line += char;
        }
      } else {
        line += line ? word : word.trimStart();
      }
      if (top >= y + h) break;
    }
    if (top >= y + h) break;
    ctx.fillText(line.trimEnd(), x + padding, top);
    top += leading;
    if (top >= y + h) break;
  }
  ctx.restore();
}

function drawRoundedBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  mode: "fill" | "stroke",
) {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  if (r > 0 && typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (mode === "fill") ctx.fill();
    else ctx.stroke();
  } else if (mode === "fill") {
    ctx.fillRect(x, y, w, h);
  } else {
    ctx.strokeRect(x, y, w, h);
  }
}

export function drawShape(ctx: CanvasRenderingContext2D, s: Shape) {
  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const [a, b] = s.points;
  switch (s.type) {
    case "pen":
    case "highlighter": {
      if (s.type === "highlighter") {
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = s.width * 5;
        ctx.lineCap = "square";
      }
      ctx.beginPath();
      s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      break;
    }
    case "line":
    case "arrow": {
      if (!b) break;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (s.type === "arrow") arrowHead(ctx, a, b, s.width);
      break;
    }
    case "rect": {
      if (!b) break;
      const r = normRect(a, b);
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(12, s.width * 2));
      } else {
        ctx.rect(r.x, r.y, r.w, r.h);
      }
      ctx.stroke();
      break;
    }
    case "ellipse": {
      if (!b) break;
      const r = normRect(a, b);
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "redact": {
      if (!b) break;
      const r = normRect(a, b);
      ctx.fillStyle = "#0a2540";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      break;
    }
    case "text": {
      if (s.box) {
        const {
          background,
          opacity,
          border,
          borderWidth,
          fontSize,
          w,
          h,
          padding,
          fontFamily,
          borderRadius = 0,
        } = s.box;
        if (opacity > 0) {
          ctx.fillStyle = background;
          ctx.globalAlpha = opacity / 100;
          drawRoundedBox(ctx, a.x, a.y, w, h, borderRadius, "fill");
          ctx.globalAlpha = 1;
        }
        if (borderWidth > 0) {
          const inset = borderWidth / 2;
          ctx.strokeStyle = border;
          ctx.lineWidth = borderWidth;
          drawRoundedBox(
            ctx,
            a.x + inset,
            a.y + inset,
            Math.max(0, w - borderWidth),
            Math.max(0, h - borderWidth),
            Math.max(0, borderRadius - inset),
            "stroke",
          );
        }
        const effectivePadding = padding !== undefined ? padding : Math.max(6, borderWidth + 4);
        if (s.richDoc || fontFamily) {
          drawRichText(ctx, ensureRichDoc(s.richDoc, s.text ?? ""), {
            x: a.x,
            y: a.y,
            w,
            h,
            baseFontSize: fontSize,
            baseFontFamily: fontFamily ?? DEFAULT_FONT_ID,
            baseColor: s.color,
            padding: effectivePadding,
          });
        } else {
          ctx.fillStyle = s.color;
          drawBoxText(ctx, s.text ?? "", bounds(s), fontSize, effectivePadding);
        }
        break;
      }
      const size = textSize(s.width);
      ctx.font = `600 ${size}px "Avenir Next", "Segoe UI", -apple-system, sans-serif`;
      ctx.textBaseline = "alphabetic";
      ctx.lineWidth = Math.max(3, size / 6);
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.strokeText(s.text ?? "", a.x, a.y);
      ctx.fillText(s.text ?? "", a.x, a.y);
      break;
    }
    case "step": {
      const r = (s.diameter ?? stepRadius(s.width) * 2) / 2;
      ctx.beginPath();
      ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      const label = String(s.n ?? 1);
      ctx.font = `800 ${Math.round(Math.min(r * 1.1, (r * 2.7) / label.length))}px "Avenir Next", "Segoe UI", -apple-system, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, a.x, a.y + 1);
      break;
    }
  }
  ctx.restore();
}

export function nextStep(shapes: Shape[]): number {
  return shapes.filter((s) => s.type === "step").reduce((m, s) => Math.max(m, s.n ?? 0), 0) + 1;
}

export function validRect(rect: Rect | null | undefined): rect is Rect {
  return !!rect && [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0;
}

const SHAPE_TYPES = new Set([
  "pen",
  "highlighter",
  "arrow",
  "line",
  "rect",
  "ellipse",
  "text",
  "step",
  "redact",
  "pixelate",
]);

function normalizeLegacyShape(raw: unknown): Shape | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  // Backward-compatibility: migrate legacy "text-card" or "card" shapes into unified "text"
  if (candidate.type === "text-card" || candidate.type === "card") {
    const id = typeof candidate.id === "string" ? candidate.id : null;
    const text = typeof candidate.text === "string" ? candidate.text : "";
    const color = typeof candidate.color === "string" ? candidate.color : "#f5b740";
    const rect = candidate.rect as Rect | undefined;
    const pts = Array.isArray(candidate.points) ? (candidate.points as Pt[]) : null;
    const origin = validRect(rect) ? { x: rect.x, y: rect.y } : pts?.[0];
    if (!id || !origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) return null;
    const existingBox = candidate.box as Partial<TextBox> | undefined;
    const w = validRect(rect) ? rect.w : Number.isFinite(existingBox?.w) ? existingBox!.w! : 260;
    const h = validRect(rect) ? rect.h : Number.isFinite(existingBox?.h) ? existingBox!.h! : 150;
    return {
      id,
      type: "text",
      color: contrastingInk(color),
      width: 4,
      points: [origin],
      text,
      richDoc: isValidRichDoc(candidate.richDoc) ? candidate.richDoc : plainTextToRichDoc(text),
      box: {
        w,
        h,
        fontSize: Number.isFinite(existingBox?.fontSize) && existingBox!.fontSize! > 0 ? existingBox!.fontSize! : 24,
        background: typeof existingBox?.background === "string" ? existingBox.background : color,
        opacity: Number.isFinite(existingBox?.opacity) ? existingBox!.opacity! : 100,
        border: typeof existingBox?.border === "string" ? existingBox.border : color,
        borderWidth: Number.isFinite(existingBox?.borderWidth) ? existingBox!.borderWidth! : 0,
        padding: Number.isFinite(existingBox?.padding) ? existingBox!.padding! : 12,
        fontFamily: typeof existingBox?.fontFamily === "string" ? existingBox.fontFamily : DEFAULT_FONT_ID,
        borderRadius: Number.isFinite(existingBox?.borderRadius) ? existingBox!.borderRadius! : 10,
      },
    };
  }
  return candidate as unknown as Shape;
}

function validShape(shape: Shape): boolean {
  if (!shape || typeof shape.id !== "string" || !SHAPE_TYPES.has(shape.type) || typeof shape.color !== "string") {
    return false;
  }
  if (
    !Number.isFinite(shape.width) ||
    shape.width <= 0 ||
    !Array.isArray(shape.points) ||
    !shape.points.length ||
    !shape.points.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
  ) {
    return false;
  }
  if (shape.type === "step") {
    return shape.diameter === undefined || (Number.isFinite(shape.diameter) && shape.diameter > 0);
  }
  if (shape.type !== "text") return true;
  if (typeof shape.text !== "string" && !isValidRichDoc(shape.richDoc)) return false;
  if (shape.richDoc !== undefined && !isValidRichDoc(shape.richDoc)) return false;
  const box = shape.box;
  return (
    !box ||
    ([box.w, box.h, box.fontSize].every((value) => Number.isFinite(value) && value > 0) &&
      Number.isFinite(box.opacity) &&
      box.opacity >= 0 &&
      box.opacity <= 100 &&
      Number.isFinite(box.borderWidth) &&
      box.borderWidth >= 0 &&
      typeof box.background === "string" &&
      typeof box.border === "string" &&
      (box.padding === undefined || (Number.isFinite(box.padding) && box.padding >= 0 && box.padding <= 120)) &&
      (box.fontFamily === undefined || typeof box.fontFamily === "string") &&
      (box.borderRadius === undefined || (Number.isFinite(box.borderRadius) && box.borderRadius >= 0 && box.borderRadius <= 100)))
  );
}

export function parseDoc(value: Partial<EditorDoc> | null): EditorDoc {
  if (value?.version === 1 && Array.isArray(value.shapes)) {
    const normalized: Shape[] = [];
    for (const raw of value.shapes) {
      const shape = normalizeLegacyShape(raw);
      if (shape && validShape(shape)) {
        if (shape.type === "text" && shape.text === undefined && shape.richDoc) {
          normalized.push({ ...shape, text: richDocToPlainText(shape.richDoc) });
        } else {
          normalized.push(shape);
        }
      }
    }
    return {
      version: 1,
      shapes: normalized,
      crop: validRect(value.crop) ? value.crop : null,
    };
  }
  return { version: 1, shapes: [], crop: null };
}
