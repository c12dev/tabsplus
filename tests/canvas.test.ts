import { describe, expect, it } from "vitest";
import {
  EMPTY_BOUNDS,
  MAX_EXPORT_EDGE,
  MAX_EXPORT_PIXELS,
  MAX_PREVIEW_BYTES,
  PRIMARY_IMAGE,
  cropRect,
  duplicateObjects,
  fitCrop,
  hitObject,
  moveCrop,
  moveObjects,
  paintCanvas,
  parseCanvas,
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
} from "../src/canvas/canvas";
import type { Shape } from "../src/canvas/imageEditor";

const image = (w: number, h: number) => ({ naturalWidth: w, naturalHeight: h }) as HTMLImageElement;
const rect: Shape = { id: "a", type: "rect", color: "#e5484d", width: 6, points: [{ x: 40, y: 30 }, { x: 200, y: 140 }] };
const doc = (patch: Partial<CanvasDoc> = {}): CanvasDoc => ({
  version: 1,
  shapes: [],
  crop: null,
  nodes: [],
  connections: [],
  background: null,
  ...patch,
});

function recordingCanvas() {
  const calls: string[] = [];
  const canvas = { width: 0, height: 0 } as HTMLCanvasElement;
  const ctx = new Proxy({ canvas } as Record<string, unknown>, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : (...args: unknown[]) => {
            calls.push(`${key}(${args.map((arg) => (typeof arg === "object" ? "image" : arg)).join(",")})`);
            return key === "measureText" ? { width: 10 } : undefined;
          },
    set: (target, key: string, value) => {
      target[key] = value;
      return true;
    },
  });
  canvas.getContext = (() => ctx) as unknown as HTMLCanvasElement["getContext"];
  return { canvas, calls };
}

describe("parseCanvas", () => {
  it("migrates legacy card and text-card records to unified Text shapes while keeping sections, images, and connections", () => {
    const at = { x: 0, y: 0, w: 100, h: 60 };
    const sectionNode = { id: "section", type: "section", color: "#315da8", rect: at, text: "Group" };
    const imageNode = {
      id: "image",
      type: "image",
      color: "#000000",
      rect: at,
      asset: "canvas-0b0e7a3c-1111-4222-8333-444455556666.png",
    };
    const connections = [{ id: "edge", from: "card", to: PRIMARY_IMAGE, color: "#e5484d", width: 3 }];
    const parsed = parseCanvas(
      JSON.stringify({
        version: 1,
        shapes: [
          { id: "legacy-tc", type: "text-card", color: "#315da8", rect: { x: 10, y: 20, w: 180, h: 90 }, text: "Legacy card" },
        ],
        crop: null,
        background: "#FFffFF",
        nodes: [
          { id: "card", type: "card", color: "#f5b740", rect: at, text: "Note" },
          sectionNode,
          imageNode,
          { id: "escape", type: "image", color: "#000000", rect: at, asset: "../item.json" },
          { id: "other", type: "image", color: "#000000", rect: at, asset: "original.png" },
          { id: "flat", type: "card", color: "#000000", rect: { ...at, w: 0 }, text: "x" },
          null,
        ],
        connections: [
          ...connections,
          { id: "thin", from: "card", to: "section", color: "#000000", width: 0 },
          null,
        ],
      }),
    );
    expect(parsed.nodes).toEqual([sectionNode, imageNode]);
    expect(parsed.connections).toEqual(connections);
    expect(parsed.shapes).toHaveLength(2);
    const migratedCard = parsed.shapes.find((s) => s.id === "card")!;
    expect(migratedCard.type).toBe("text");
    expect(migratedCard.text).toBe("Note");
    expect(migratedCard.box?.background).toBe("#f5b740");
    expect(migratedCard.box?.opacity).toBe(100);
    expect(migratedCard.box?.fontFamily).toBe("inter");
    expect(migratedCard.richDoc?.type).toBe("doc");

    const migratedTextCard = parsed.shapes.find((s) => s.id === "legacy-tc")!;
    expect(migratedTextCard.type).toBe("text");
    expect(migratedTextCard.text).toBe("Legacy card");
    expect(migratedTextCard.color).toBe("#ffffff"); // contrasting ink on dark blue

    expect(parsed.background).toBe("#FFffFF");
    expect(parseCanvas(JSON.stringify({ version: 1, shapes: [], background: "url(x)" })).background).toBeNull();
  });

  it("resizes unified Text boxes smoothly across all 8 crop-style handles", () => {
    const start = { x: 100, y: 80, w: 240, h: 120 };
    expect(resizeBox(start, "se", { x: 400, y: 260 })).toEqual({ x: 100, y: 80, w: 300, h: 180 });
    expect(resizeBox(start, "nw", { x: 60, y: 40 })).toEqual({ x: 60, y: 40, w: 280, h: 160 });
    expect(resizeBox(start, "e", { x: 500, y: 140 })).toEqual({ x: 100, y: 80, w: 400, h: 120 });
    expect(resizeBox(start, "w", { x: 180, y: 140 })).toEqual({ x: 180, y: 80, w: 160, h: 120 });
    expect(resizeBox(start, "n", { x: 200, y: 50 })).toEqual({ x: 100, y: 50, w: 240, h: 150 });
    expect(resizeBox(start, "s", { x: 200, y: 300 })).toEqual({ x: 100, y: 80, w: 240, h: 220 });
    // Respects minimum box size
    expect(resizeBox(start, "se", { x: 110, y: 90 }, 64, 40)).toEqual({ x: 100, y: 80, w: 64, h: 40 });
  });

  it("starts empty for missing, unreadable or foreign layers", () => {
    for (const input of [null, "", "{", "null", "[]", JSON.stringify({ version: 2, shapes: [rect] })]) {
      expect(parseCanvas(input)).toEqual(doc());
    }
  });
});

describe("canvas bounds, selection, movement, duplication, and layering", () => {
  const section = { id: "section", type: "section" as const, color: "#315da8", rect: { x: 0, y: 0, w: 300, h: 300 }, text: "Group" };
  const inside = { id: "inside", type: "card" as const, color: "#f5b740", rect: { x: 20, y: 20, w: 100, h: 60 }, text: "In" };
  const outside = { id: "outside", type: "card" as const, color: "#f5b740", rect: { x: 400, y: 20, w: 100, h: 60 }, text: "Out" };
  const board = doc({ nodes: [inside, section, outside], shapes: [rect] });

  it("computes union and sceneBounds respecting crop and revealCrop", () => {
    expect(union([])).toBe(EMPTY_BOUNDS);
    const cropped = doc({ crop: { x: 70, y: 0, w: 260, h: 260 } });
    expect(sceneBounds(image(400, 260), cropped)).toEqual({ x: 70, y: 0, w: 260, h: 260 });
    expect(sceneBounds(image(400, 260), cropped, null, true)).toEqual({ x: 0, y: 0, w: 400, h: 260 });
    expect(sceneBounds(null, cropped)).toBe(EMPTY_BOUNDS);
  });

  it("picks marks over cards and cards over sections, and moves section children together", () => {
    expect(hitObject(board, { x: 50, y: 50 })?.id).toBe("a");
    expect(hitObject(board, { x: 25, y: 25 })?.id).toBe("inside");
    expect(hitObject(board, { x: 250, y: 250 })?.id).toBe("section");
    expect(hitObject(board, { x: 900, y: 900 })).toBeUndefined();

    const moved = moveObjects(board, new Set(["section"]), 10, 5);
    expect(moved.nodes.map((node) => [node.id, node.rect.x, node.rect.y])).toEqual([
      ["inside", 30, 25],
      ["section", 10, 5],
      ["outside", 400, 20],
    ]);
    expect(moved.shapes[0].points[0]).toEqual({ x: 50, y: 35 });
  });

  it("duplicates selected objects with offset and reorders layers", () => {
    let seq = 0;
    const dup = duplicateObjects(board, new Set(["inside", "a"]), 20, () => `copy-${++seq}`);
    expect(dup.ids.size).toBe(2);
    expect(dup.doc.nodes.length).toBe(4);
    expect(dup.doc.shapes.length).toBe(2);
    expect(dup.doc.nodes[3].rect).toEqual({ x: 40, y: 40, w: 100, h: 60 });

    const reordered = reorderObject(dup.doc, "a", "forward");
    expect(reordered.shapes.map((s) => s.id)).toEqual(["copy-2", "a"]);
    const sentBack = reorderObject(reordered, "a", "backward");
    expect(sentBack.shapes.map((s) => s.id)).toEqual(["a", "copy-2"]);
  });
});

describe("crop move, resize, and apply geometry", () => {
  const limit = { x: 0, y: 0, w: 400, h: 260 };

  it("clamps free and ratio-locked crop draws to image bounds", () => {
    expect(cropRect({ x: 350, y: 200 }, { x: 900, y: -40 }, null, limit)).toEqual({ x: 350, y: 0, w: 50, h: 200 });
    expect(cropRect({ x: 0, y: 0 }, { x: 390, y: 390 }, 1, limit)).toEqual({ x: 0, y: 0, w: 260, h: 260 });
    expect(fitCrop(limit, 1)).toEqual({ x: 70, y: 0, w: 260, h: 260 });
    expect(ratioLabel(1920, 1080)).toBe("16:9");
  });

  it("moves crop without changing dimensions and resizes across all 8 handles", () => {
    const start = { x: 100, y: 50, w: 120, h: 80 };
    expect(moveCrop(start, 40, -20, limit)).toEqual({ x: 140, y: 30, w: 120, h: 80 });
    expect(moveCrop(start, -500, -500, limit)).toEqual({ x: 0, y: 0, w: 120, h: 80 });
    expect(moveCrop(start, 500, 500, limit)).toEqual({ x: 280, y: 180, w: 120, h: 80 });

    const box = { x: 100, y: 60, w: 160, h: 120 };
    expect(resizeCrop(box, "nw", { x: 40, y: 20 }, null, limit)).toEqual({ x: 40, y: 20, w: 220, h: 160 });
    expect(resizeCrop(box, "ne", { x: 320, y: 30 }, null, limit)).toEqual({ x: 100, y: 30, w: 220, h: 150 });
    expect(resizeCrop(box, "sw", { x: 50, y: 240 }, null, limit)).toEqual({ x: 50, y: 60, w: 210, h: 180 });
    expect(resizeCrop(box, "se", { x: 350, y: 220 }, null, limit)).toEqual({ x: 100, y: 60, w: 250, h: 160 });
    expect(resizeCrop(box, "n", { x: 180, y: 10 }, null, limit)).toEqual({ x: 100, y: 10, w: 160, h: 170 });
    expect(resizeCrop(box, "s", { x: 180, y: 250 }, null, limit)).toEqual({ x: 100, y: 60, w: 160, h: 190 });
    expect(resizeCrop(box, "w", { x: 20, y: 120 }, null, limit)).toEqual({ x: 20, y: 60, w: 240, h: 120 });
    expect(resizeCrop(box, "e", { x: 380, y: 120 }, null, limit)).toEqual({ x: 100, y: 60, w: 280, h: 120 });
  });

  it("maintains locked aspect ratios on corner and edge handles and compares rects within epsilon", () => {
    const square = { x: 100, y: 80, w: 100, h: 100 };
    expect(resizeCrop(square, "se", { x: 160, y: 180 }, 1, limit)).toEqual({ x: 100, y: 80, w: 60, h: 60 });
    expect(resizeCrop(square, "e", { x: 260, y: 130 }, 1, limit)).toEqual({ x: 100, y: 50, w: 160, h: 160 });
    expect(rectsEqual({ x: 10, y: 20, w: 30, h: 40 }, { x: 10.0005, y: 20, w: 30, h: 40 })).toBe(true);
    expect(rectsEqual({ x: 10, y: 20, w: 30, h: 40 }, { x: 11, y: 20, w: 30, h: 40 })).toBe(false);
  });
});

describe("rendering and preview scaling", () => {
  it("clips cropped image unless revealCrop is true, paints redactions last, and supports JPEG matte", () => {
    const { canvas, calls } = recordingCanvas();
    const pen: Shape = { id: "pen", type: "pen", color: "#e5484d", width: 3, points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] };
    const redact: Shape = { id: "redact", type: "redact", color: "#0a2540", width: 6, points: [{ x: 10, y: 10 }, { x: 50, y: 40 }] };
    const region = { x: 70, y: 0, w: 260, h: 260 };
    paintCanvas(canvas, image(400, 260), doc({ shapes: [redact, pen], crop: region }), new Map(), region, { w: 130, h: 130 });
    expect(calls.indexOf("clip()")).toBeLessThan(calls.indexOf("drawImage(image,0,0)"));
    expect(calls.indexOf("fillRect(10,10,40,30)")).toBeGreaterThan(calls.indexOf("lineTo(9,9)"));

    const revealed = recordingCanvas();
    paintCanvas(revealed.canvas, image(400, 260), doc({ crop: region }), new Map(), { x: 0, y: 0, w: 400, h: 260 }, { w: 400, h: 260, revealCrop: true });
    expect(revealed.calls).not.toContain("clip()");

    const matted = recordingCanvas();
    paintCanvas(matted.canvas, null, doc({ shapes: [rect] }), new Map(), { x: 0, y: 0, w: 300, h: 200 }, { w: 300, h: 200, matte: "#ffffff" });
    expect(matted.calls.at(-2)).toBe("fillRect(0,0,300,200)");
    expect(previewSize({ x: 0, y: 0, w: 12000, h: 2000 }, 4)).toEqual({ w: 6144, h: 1024 });
  });

  it("caps renderCanvasPreview to export edge/pixel and byte limits", async () => {
    const blob = (size: number) => ({ size }) as Blob;
    const wide = await renderCanvasPreview({ x: 0, y: 0, w: 40000, h: 1000 }, async () => blob(1));
    expect(wide).toMatchObject({ w: MAX_EXPORT_EDGE, h: Math.round((1000 * MAX_EXPORT_EDGE) / 40000) });

    const dense = await renderCanvasPreview({ x: 0, y: 0, w: 8000, h: 8000 }, async () => blob(1));
    expect(dense.w * dense.h).toBeLessThanOrEqual(MAX_EXPORT_PIXELS + dense.w);

    const stepped = await renderCanvasPreview({ x: 0, y: 0, w: 4000, h: 3000 }, async (w, h) => blob(w * h * 4));
    expect(stepped.blob.size).toBeLessThanOrEqual(MAX_PREVIEW_BYTES);
  });
});
