import { describe, expect, it } from "vitest";
import {
  bounds,
  drawShape,
  move,
  nextStep,
  normRect,
  parseDoc,
  stepRadius,
  textSize,
  validRect,
  type Shape,
} from "../src/canvas/imageEditor";

const LEGACY_LAYERS = JSON.stringify({
  version: 1,
  shapes: [
    { id: "a", type: "rect", color: "#e5484d", width: 6, points: [{ x: 40, y: 30 }, { x: 200, y: 140 }] },
    { id: "b", type: "text", color: "#315da8", width: 6, points: [{ x: 60, y: 90 }], text: "Check this" },
    { id: "c", type: "step", color: "#e5484d", width: 6, points: [{ x: 300, y: 80 }], n: 1 },
    { id: "d", type: "pen", color: "#0a2540", width: 3, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 9 }] },
    { id: "e", type: "redact", color: "#0a2540", width: 6, points: [{ x: 10, y: 10 }, { x: 50, y: 40 }] },
    { id: "f", type: "pixelate", color: "#0a2540", width: 6, points: [{ x: 60, y: 10 }, { x: 90, y: 40 }] },
  ],
  crop: { x: 10, y: 20, w: 300, h: 200 },
});

function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : (...args: unknown[]) => {
            calls.push(`${key}(${args.join(",")})`);
          },
    set: (target, key: string, value) => {
      target[key] = value;
      return true;
    },
  });
  return { calls, ctx: ctx as unknown as CanvasRenderingContext2D & Record<string, unknown> };
}

describe("imageEditor layers and drawing", () => {
  it("reopens saved layers with every mark and the crop", () => {
    const doc = parseDoc(JSON.parse(LEGACY_LAYERS));
    expect(doc.version).toBe(1);
    expect(doc.shapes.map((shape) => shape.type)).toEqual(["rect", "text", "step", "pen", "redact", "pixelate"]);
    expect(doc.shapes).toEqual(JSON.parse(LEGACY_LAYERS).shapes);
    expect(doc.crop).toEqual({ x: 10, y: 20, w: 300, h: 200 });
  });

  it("keeps baseline text and step geometry when no box or diameter was saved", () => {
    const [, text, step] = parseDoc(JSON.parse(LEGACY_LAYERS)).shapes;
    const size = textSize(6);
    expect(bounds(text)).toEqual({ x: 60, y: 90 - size, w: "Check this".length * size * 0.56, h: size * 1.3 });
    const r = stepRadius(6);
    expect(bounds(step)).toEqual({ x: 300 - r, y: 80 - r, w: r * 2, h: r * 2 });
  });

  it("draws baseline text and boxed text inside its box", () => {
    const legacy = recorder();
    drawShape(legacy.ctx, { id: "b", type: "text", color: "#315da8", width: 6, points: [{ x: 60, y: 90 }], text: "Check this" });
    expect(legacy.calls).toContain("strokeText(Check this,60,90)");
    expect(legacy.calls).toContain("fillText(Check this,60,90)");
    expect(legacy.calls.some((call) => call.startsWith("fillRect"))).toBe(false);

    const boxed = recorder();
    (boxed.ctx as unknown as { measureText: (text: string) => { width: number } }).measureText = (text) => ({ width: text.length * 10 });
    drawShape(boxed.ctx, {
      id: "g",
      type: "text",
      color: "#ffffff",
      width: 6,
      points: [{ x: 20, y: 30 }],
      text: "Boxed",
      box: { w: 200, h: 80, fontSize: 24, background: "#0a2540", opacity: 50, border: "#315da8", borderWidth: 2 },
    });
    expect(boxed.calls).toContain("fillRect(20,30,200,80)");
    expect(boxed.calls).toContain("strokeRect(21,31,198,78)");
    expect(boxed.calls).toContain("fillText(Boxed,26,36)");
  });

  it("drops malformed marks and keeps valid ones in parseDoc", () => {
    const good: Shape = { id: "ok", type: "arrow", color: "#e5484d", width: 6, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] };
    const doc = parseDoc({
      version: 1,
      crop: { x: 0, y: 0, w: 0, h: 50 },
      shapes: [
        good,
        null,
        { ...good, id: "type", type: "script" },
        { ...good, id: 7 },
        { ...good, id: "width", width: 0 },
        { ...good, id: "points", points: [] },
        { ...good, id: "nan", points: [{ x: Number.NaN, y: 1 }] },
        { ...good, id: "text", type: "text", text: undefined },
        { ...good, id: "box", type: "text", text: "x", box: { w: 10, h: 10, fontSize: 12, background: "#000000", opacity: 140, border: "#000000", borderWidth: 0 } },
        { ...good, id: "step", type: "step", diameter: -4 },
      ],
    } as never);
    expect(doc.shapes).toEqual([good]);
    expect(doc.crop).toBeNull();
  });

  it("computes shape geometry, movement, step numbering, and rect validation", () => {
    expect(normRect({ x: 30, y: 40 }, { x: 10, y: 5 })).toEqual({ x: 10, y: 5, w: 20, h: 35 });

    const points = [{ x: 10, y: 10 }, { x: 50, y: 30 }];
    const shape = (type: Shape["type"]): Shape => ({ id: type, type, color: "#000000", width: 4, points });
    expect(bounds(shape("line"))).toEqual({ x: 6, y: 6, w: 48, h: 28 });
    expect(bounds(shape("highlighter"))).toEqual({ x: 0, y: 0, w: 60, h: 40 });
    expect(bounds(shape("arrow"))).toEqual({ x: -6, y: -6, w: 72, h: 52 });

    const pen: Shape = { id: "p", type: "pen", color: "#000000", width: 3, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] };
    expect(move(pen, 10, -2).points).toEqual([{ x: 11, y: 0 }, { x: 13, y: 2 }]);
    expect(pen.points[0]).toEqual({ x: 1, y: 2 });

    const step = (n?: number): Shape => ({ id: String(n), type: "step", color: "#000000", width: 6, points: [{ x: 0, y: 0 }], n });
    expect(nextStep([])).toBe(1);
    expect(nextStep([step(1), step(4), step(), { ...step(9), type: "pen" }])).toBe(5);

    expect(validRect({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    expect(validRect({ x: 0, y: 0, w: 0, h: 1 })).toBe(false);
    expect(validRect({ x: 0, y: Number.POSITIVE_INFINITY, w: 1, h: 1 })).toBe(false);
    expect(validRect(null)).toBe(false);
  });
});
