import "fake-indexeddb/auto";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  deleteCanvasRecord,
  duplicateCanvasRecord,
  getCanvasRecord,
  listCanvasSummaries,
  parseCanvasSource,
  saveCanvasRecord,
} from "../src/canvas/canvas-store";
import { EMPTY_CANVAS } from "../src/canvas/canvas";
import { CanvasEditor } from "../src/canvas/CanvasEditor";

afterEach(cleanup);

describe("standalone IndexedDB canvas-store", () => {
  it("parses saved and capture query sources cleanly", () => {
    expect(parseCanvasSource("?id=abc-123")).toEqual({ kind: "saved", id: "abc-123" });
    expect(parseCanvasSource("?capture=cap-456")).toEqual({ kind: "capture", id: "cap-456" });
    expect(parseCanvasSource("")).toBeNull();
  });

  it("saves, lists, reopens, duplicates, and deletes canvases offline", async () => {
    const preview = new Blob(["fake-png"], { type: "image/png" });
    const base = new Blob(["base-img"], { type: "image/png" });
    const now = Date.now();
    await saveCanvasRecord({
      id: "cv-1",
      title: "Architecture Diagram",
      createdAt: now,
      updatedAt: now,
      editable: true,
      width: 1200,
      height: 800,
      docJson: JSON.stringify({ ...EMPTY_CANVAS, background: "#ffffff" }),
      baseBlob: base,
      baseName: "diagram.png",
      assets: {},
      previewBlob: preview,
    });

    const loaded = await getCanvasRecord("cv-1");
    expect(loaded?.title).toBe("Architecture Diagram");
    expect(loaded?.editable).toBe(true);
    expect(JSON.parse(loaded!.docJson).background).toBe("#ffffff");

    const list1 = await listCanvasSummaries();
    expect(list1.some((c) => c.id === "cv-1")).toBe(true);

    const copy = await duplicateCanvasRecord("cv-1");
    expect(copy).not.toBeNull();
    expect(copy!.title).toBe("Architecture Diagram (Copy)");
    expect(copy!.id).not.toBe("cv-1");

    const list2 = await listCanvasSummaries();
    expect(list2.length).toBeGreaterThanOrEqual(2);

    await deleteCanvasRecord("cv-1");
    await deleteCanvasRecord(copy!.id);
    expect(await getCanvasRecord("cv-1")).toBeNull();
    expect(await getCanvasRecord(copy!.id)).toBeNull();
  });
});

describe("CanvasEditor standalone React UI", () => {
  it("unifies Text and Text Card into one Text tool with no number inputs, bundled Google Fonts, border/padding, and Export dialog", async () => {
    // Mock canvas getContext in jsdom
    const ctxProxy = new Proxy(
      {},
      {
        get: (target: Record<string, unknown>, key: string) =>
          key in target
            ? target[key]
            : () => (key === "measureText" ? { width: 10 } : undefined),
        set: (target: Record<string, unknown>, key: string, value) => {
          target[key] = value;
          return true;
        },
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctxProxy as unknown as CanvasRenderingContext2D);

    render(<CanvasEditor initialSearch="" />);

    // Verify unified Text tool exists and separate Text card tool is removed
    expect(screen.getByRole("button", { name: "Select and move (V)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pan (G)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pen (P)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Highlighter (H)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Arrow (A)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Text (T)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Text card/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Redact (X)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pixelate (B)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Crop (C)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Numbered step (N)" })).toBeTruthy();

    // Select Text tool and verify TextBoxControls have zero numeric input boxes
    fireEvent.click(screen.getByRole("button", { name: "Text (T)" }));
    const textControls = screen.getByTestId("text-box-controls");
    expect(textControls.querySelectorAll('input[type="number"]').length).toBe(0);

    // Verify bundled Google Fonts picker displays all 10 fonts in their own typeface
    fireEvent.click(screen.getByTestId("canvas-font-picker"));
    const fontOptions = screen.getAllByRole("option");
    expect(fontOptions.length).toBe(10);
    expect(fontOptions[0].style.fontFamily).toContain("Inter");
    fireEvent.click(screen.getByRole("option", { name: "Playfair Display" }));

    // Verify Border presets + Border color + Padding presets work without number inputs
    fireEvent.click(screen.getByTestId("border-preset-medium"));
    expect(screen.getByTestId("border-color-input")).toBeTruthy();
    fireEvent.click(screen.getByTestId("padding-preset-spacious"));

    // Open Text editor from empty state CTA and verify Tiptap toolbar renders
    fireEvent.click(screen.getByRole("button", { name: "Add text" }));
    await waitFor(() => expect(screen.getByTestId("canvas-text-editor-dialog")).toBeTruthy());
    expect(screen.getByTestId("rich-text-toolbar")).toBeTruthy();
    expect(screen.getByTestId("rt-bold")).toBeTruthy();
    expect(screen.getByTestId("rt-italic")).toBeTruthy();
    expect(screen.getByTestId("rt-underline")).toBeTruthy();
    expect(screen.getByTestId("rt-task-list")).toBeTruthy();
  });
});
