import { describe, expect, it } from "vitest";
import {
  DEFAULT_FONT_ID,
  GOOGLE_FONTS,
  getBundledFont,
  getFontCssFamily,
  isValidFontId,
} from "../src/rich-text/fonts";
import {
  BORDER_PRESETS,
  PADDING_PRESETS,
  clampPadding,
  firstLineTitle,
  nearestBorderWidth,
  plainTextToRichDoc,
  richDocToMarkdown,
  richDocToPlainText,
  type RichTextDoc,
} from "../src/rich-text/tiptap-utils";
import { drawRichText } from "../src/rich-text/canvas-rich-render";
import { drawShape, type Shape } from "../src/canvas/imageEditor";

function createCanvasRecorder() {
  const calls: string[] = [];
  const fonts: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key === "measureText") {
        return (text: string) => ({ width: text.length * 8 });
      }
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        calls.push(`${key}(${args.join(",")})`);
      };
    },
    set: (target, key: string, value) => {
      target[key] = value;
      if (key === "font" && typeof value === "string") {
        fonts.push(value);
      }
      return true;
    },
  });
  return {
    calls,
    fonts,
    ctx: ctx as unknown as CanvasRenderingContext2D & Record<string, unknown>,
  };
}

describe("Bundled offline Google Fonts", () => {
  it("provides 10 unique bundled Google Fonts with clean CSS stacks and lookup fallbacks", () => {
    expect(GOOGLE_FONTS).toHaveLength(10);
    const ids = new Set(GOOGLE_FONTS.map((f) => f.id));
    expect(ids.size).toBe(10);
    expect(isValidFontId(DEFAULT_FONT_ID)).toBe(true);
    expect(isValidFontId("unknown-font")).toBe(false);

    expect(getBundledFont("playfair-display").family).toBe("Playfair Display");
    expect(getBundledFont("JetBrains Mono").id).toBe("jetbrains-mono");
    expect(getFontCssFamily("merriweather")).toContain("'Merriweather'");
    expect(getBundledFont("nonexistent").id).toBe(DEFAULT_FONT_ID);
  });
});

describe("Border & Padding presets and Tiptap serialization", () => {
  it("normalizes border width and inner padding presets cleanly without numeric inputs", () => {
    expect(BORDER_PRESETS.map((p) => p.width)).toEqual([0, 1, 2, 4]);
    expect(PADDING_PRESETS.map((p) => p.px)).toEqual([0, 8, 16, 24]);
    expect(nearestBorderWidth(0)).toBe(0);
    expect(nearestBorderWidth(1)).toBe(1);
    expect(nearestBorderWidth(2.4)).toBe(2);
    expect(nearestBorderWidth(8)).toBe(4);
    expect(clampPadding(-5)).toBe(0);
    expect(clampPadding(16.4)).toBe(16);
    expect(clampPadding(99)).toBe(36);
  });

  it("serializes rich Tiptap documents to plain text, Markdown, and first-line titles accurately", () => {
    const doc: RichTextDoc = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Sprint Plan" }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Ship ", marks: [{ type: "bold" }] },
            { type: "text", text: "Stickies", marks: [{ type: "italic" }, { type: "underline" }] },
            { type: "text", text: " fast", marks: [{ type: "strike" }] },
          ],
        },
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: true },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Bundle fonts" }] }],
            },
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Test popout" }] }],
            },
          ],
        },
      ],
    };

    const plain = richDocToPlainText(doc);
    expect(plain).toContain("Sprint Plan");
    expect(plain).toContain("Ship Stickies fast");
    expect(plain).toContain("[x] Bundle fonts");
    expect(plain).toContain("[ ] Test popout");
    expect(firstLineTitle(plain)).toBe("Sprint Plan");

    const md = richDocToMarkdown(doc);
    expect(md).toContain("# Sprint Plan");
    expect(md).toContain("**Ship **");
    expect(md).toContain("<u>*Stickies*</u>");
    expect(md).toContain("~~ fast~~");
    expect(md).toContain("- [x] Bundle fonts");
    expect(md).toContain("- [ ] Test popout");

    const roundtrip = plainTextToRichDoc("Line one\nLine two");
    expect(richDocToPlainText(roundtrip)).toBe("Line one\nLine two");
  });
});

describe("Canvas 2D rich-text rendering", () => {
  it("renders bundled Google Font, rich marks, lists, padding, fill, and border onto Canvas", () => {
    const rec = createCanvasRecorder();
    const richDoc: RichTextDoc = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2, textAlign: "center" },
          content: [{ type: "text", text: "Heading" }],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Bolded",
              marks: [{ type: "bold" }, { type: "underline" }, { type: "highlight", attrs: { color: "#fef08a" } }],
            },
          ],
        },
      ],
    };

    const shape: Shape = {
      id: "rich-1",
      type: "text",
      color: "#0a2540",
      width: 4,
      points: [{ x: 40, y: 50 }],
      text: "Heading\nBolded",
      richDoc,
      box: {
        w: 320,
        h: 160,
        fontSize: 20,
        background: "#ffffff",
        opacity: 100,
        border: "#e5484d",
        borderWidth: 2,
        padding: 24,
        fontFamily: "playfair-display",
        borderRadius: 10,
      },
    };

    drawShape(rec.ctx, shape);

    // Uses bundled Playfair Display font on CanvasRenderingContext2D
    expect(rec.fonts.some((f) => f.includes("'Playfair Display'"))).toBe(true);
    // Draws border & background fill via roundRect (or rect fallback)
    expect(rec.calls.some((c) => c.startsWith("roundRect(40,50,320,160,10)") || c.startsWith("fillRect(40,50,320,160)"))).toBe(true);
    expect(rec.calls.some((c) => c.startsWith("fillText(Heading,"))).toBe(true);
    expect(rec.calls.some((c) => c.startsWith("fillText(Bolded,"))).toBe(true);

    // Verify padding directly shifts rendered x coordinate
    const recTight = createCanvasRecorder();
    const recWide = createCanvasRecorder();
    const simpleDoc = plainTextToRichDoc("PaddingCheck");
    drawRichText(recTight.ctx, simpleDoc, {
      x: 10,
      y: 20,
      w: 240,
      h: 100,
      baseFontSize: 18,
      baseFontFamily: "inter",
      baseColor: "#0a2540",
      padding: 8,
    });
    drawRichText(recWide.ctx, simpleDoc, {
      x: 10,
      y: 20,
      w: 240,
      h: 100,
      baseFontSize: 18,
      baseFontFamily: "inter",
      baseColor: "#0a2540",
      padding: 24,
    });
    const tightDraw = recTight.calls.find((c) => c.startsWith("fillText(PaddingCheck,"))!;
    const wideDraw = recWide.calls.find((c) => c.startsWith("fillText(PaddingCheck,"))!;
    expect(tightDraw).toContain("fillText(PaddingCheck,18,");
    expect(wideDraw).toContain("fillText(PaddingCheck,34,");
  });
});
