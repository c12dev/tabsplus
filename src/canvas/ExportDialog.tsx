import * as React from "react";
import { MAX_EXPORT_EDGE, MAX_EXPORT_PIXELS, clamp, cropRect, fitCrop } from "./canvas";
import type { Pt, Rect } from "./imageEditor";
import {
  ColorField,
  NumberField,
  cropPresetLabel,
  presetAspectRatio,
  type CropPreset,
  type ExportSettings,
} from "./controls";

export type Destination = "saved" | "folder" | "clipboard";
export interface ExportRegion {
  id: string;
  label: string;
  rect: Rect;
}

const TITLES: Record<Destination, string> = {
  saved: "Save canvas",
  folder: "Download image",
  clipboard: "Copy to clipboard",
};

const ACTIONS: Record<Destination, string> = {
  saved: "Save",
  folder: "Download",
  clipboard: "Copy",
};

const EXPORT_CROP_PRESETS: CropPreset[] = [
  "free",
  "1:1",
  "16:9",
  "4:3",
  "3:2",
  "4:5",
  "9:16",
  "1.91:1",
];
const PREVIEW_MAX_W = 420;
const PREVIEW_MAX_H = 200;

type ExportCropPreset = "full" | CropPreset;
type Corner = "nw" | "ne" | "sw" | "se";
const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
type Drag =
  | { kind: "draw"; start: Pt }
  | { kind: "move"; start: Pt; initial: Rect }
  | { kind: "resize"; anchor: Pt };

function roundRectInside(rect: Rect, limit: Rect): Rect {
  const x = clamp(Math.round(rect.x), limit.x, limit.x + Math.max(0, limit.w - 1));
  const y = clamp(Math.round(rect.y), limit.y, limit.y + Math.max(0, limit.h - 1));
  const w = clamp(Math.round(rect.w), 1, Math.max(1, limit.x + limit.w - x));
  const h = clamp(Math.round(rect.h), 1, Math.max(1, limit.y + limit.h - y));
  return { x, y, w, h };
}

export function ExportDialog({
  destination,
  regions,
  settings,
  keepEditable,
  busy,
  error,
  setSettings,
  setKeepEditable,
  exportName,
  onNameChange,
  renderPreview,
  close,
  onExport,
}: {
  destination: Destination;
  regions: ExportRegion[];
  settings: ExportSettings;
  keepEditable: boolean;
  busy: boolean;
  error: string | null;
  setSettings: (settings: ExportSettings) => void;
  setKeepEditable: (value: boolean) => void;
  exportName?: string;
  onNameChange: (title: string) => void;
  renderPreview?: (
    canvas: HTMLCanvasElement,
    area: Rect,
    width: number,
    height: number,
    matte?: string,
  ) => void;
  close: () => void;
  onExport: (rect: Rect, width: number, height: number) => void;
}) {
  const [scope, setScope] = React.useState(regions[0].id);
  const [cropPreset, setCropPreset] = React.useState<ExportCropPreset>("full");
  const [crop, setCrop] = React.useState<Rect | null>(null);
  const previewCanvasRef = React.useRef<HTMLCanvasElement>(null);
  const previewStageRef = React.useRef<HTMLDivElement>(null);
  const dragRef = React.useRef<Drag | null>(null);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, close]);

  const baseRegion = (regions.find((candidate) => candidate.id === scope) ?? regions[0]).rect;
  const activeRegion = crop ? roundRectInside(crop, baseRegion) : baseRegion;
  const ratio = activeRegion.w / activeRegion.h;
  const custom = settings.size === "custom";
  const width = custom
    ? settings.width
    : Math.max(1, Math.round((activeRegion.w * Number(settings.size)) / 100));
  const height = custom
    ? settings.lock
      ? Math.max(1, Math.round(width / ratio))
      : settings.height
    : Math.max(1, Math.round((activeRegion.h * Number(settings.size)) / 100));

  const editable = destination === "saved" && keepEditable;
  const allowed =
    editable ||
    (width <= MAX_EXPORT_EDGE &&
      height <= MAX_EXPORT_EDGE &&
      width * height <= MAX_EXPORT_PIXELS);
  const change = (patch: Partial<ExportSettings>) => setSettings({ ...settings, ...patch });

  const previewScale = Math.min(
    PREVIEW_MAX_W / Math.max(1, baseRegion.w),
    PREVIEW_MAX_H / Math.max(1, baseRegion.h),
    1,
  );
  const previewW = Math.max(1, Math.round(baseRegion.w * previewScale));
  const previewH = Math.max(1, Math.round(baseRegion.h * previewScale));

  React.useEffect(() => {
    if (editable || !renderPreview || !previewCanvasRef.current) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderPreview(
      previewCanvasRef.current,
      baseRegion,
      Math.max(1, Math.round(previewW * dpr)),
      Math.max(1, Math.round(previewH * dpr)),
      settings.format === "jpeg" ? settings.matte : undefined,
    );
  }, [editable, renderPreview, baseRegion, previewW, previewH, settings.format, settings.matte]);

  const applyPreset = (next: ExportCropPreset) => {
    setCropPreset(next);
    if (next === "full") {
      setCrop(null);
      return;
    }
    const targetRatio = presetAspectRatio(next, baseRegion);
    if (targetRatio) {
      setCrop(roundRectInside(fitCrop(baseRegion, targetRatio), baseRegion));
    } else if (!crop) {
      const marginX = Math.round(baseRegion.w * 0.1);
      const marginY = Math.round(baseRegion.h * 0.1);
      setCrop(
        roundRectInside(
          {
            x: baseRegion.x + marginX,
            y: baseRegion.y + marginY,
            w: Math.max(1, baseRegion.w - marginX * 2),
            h: Math.max(1, baseRegion.h - marginY * 2),
          },
          baseRegion,
        ),
      );
    }
  };

  const toRegionPoint = (clientX: number, clientY: number): Pt => {
    const box = previewStageRef.current!.getBoundingClientRect();
    const rx = box.width > 0 ? clamp((clientX - box.left) / box.width, 0, 1) : 0;
    const ry = box.height > 0 ? clamp((clientY - box.top) / box.height, 0, 1) : 0;
    return { x: baseRegion.x + rx * baseRegion.w, y: baseRegion.y + ry * baseRegion.h };
  };

  const startResize = (corner: Corner, event: React.PointerEvent) => {
    if (event.button !== 0 || busy || !crop) return;
    event.stopPropagation();
    event.preventDefault();
    const current = roundRectInside(crop, baseRegion);
    const anchor: Pt = {
      x: corner === "nw" || corner === "sw" ? current.x + current.w : current.x,
      y: corner === "nw" || corner === "ne" ? current.y + current.h : current.y,
    };
    previewStageRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { kind: "resize", anchor };
  };

  const onPreviewPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || busy) return;
    event.preventDefault();
    const point = toRegionPoint(event.clientX, event.clientY);
    previewStageRef.current?.setPointerCapture(event.pointerId);
    if (crop) {
      const current = roundRectInside(crop, baseRegion);
      const inside =
        point.x >= current.x &&
        point.x <= current.x + current.w &&
        point.y >= current.y &&
        point.y <= current.y + current.h;
      if (inside) {
        dragRef.current = { kind: "move", start: point, initial: current };
        return;
      }
    }
    dragRef.current = { kind: "draw", start: point };
  };

  const onPreviewPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const point = toRegionPoint(event.clientX, event.clientY);
    if (drag.kind === "move") {
      const x = clamp(
        Math.round(drag.initial.x + point.x - drag.start.x),
        baseRegion.x,
        baseRegion.x + baseRegion.w - drag.initial.w,
      );
      const y = clamp(
        Math.round(drag.initial.y + point.y - drag.start.y),
        baseRegion.y,
        baseRegion.y + baseRegion.h - drag.initial.h,
      );
      setCrop({ x, y, w: drag.initial.w, h: drag.initial.h });
      return;
    }
    const anchor = drag.kind === "draw" ? drag.start : drag.anchor;
    const next = cropRect(anchor, point, presetAspectRatio(cropPreset, baseRegion), baseRegion);
    if (next.w >= 4 && next.h >= 4) {
      if (cropPreset === "full") setCropPreset("free");
      setCrop(roundRectInside(next, baseRegion));
    }
  };

  const onPreviewPointerUp = () => {
    dragRef.current = null;
  };

  const updateCropField = (patch: Partial<Rect>) => {
    const current = crop ? roundRectInside(crop, baseRegion) : baseRegion;
    const x = clamp(patch.x ?? current.x, baseRegion.x, baseRegion.x + Math.max(0, baseRegion.w - 1));
    const y = clamp(patch.y ?? current.y, baseRegion.y, baseRegion.y + Math.max(0, baseRegion.h - 1));
    const maxW = Math.max(1, baseRegion.x + baseRegion.w - x);
    const maxH = Math.max(1, baseRegion.y + baseRegion.h - y);
    const w = clamp(patch.w ?? current.w, 1, maxW);
    const h = clamp(patch.h ?? current.h, 1, maxH);
    setCropPreset("free");
    setCrop({ x, y, w, h });
  };

  const cropBoxStyle = crop
    ? {
        left: `${((activeRegion.x - baseRegion.x) / baseRegion.w) * 100}%`,
        top: `${((activeRegion.y - baseRegion.y) / baseRegion.h) * 100}%`,
        width: `${(activeRegion.w / baseRegion.w) * 100}%`,
        height: `${(activeRegion.h / baseRegion.h) * 100}%`,
      }
    : null;

  return (
    <div
      className="cv-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={TITLES[destination]}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <div className="cv-modal-card cv-export-dialog">
        <h2 className="cv-modal-title">{TITLES[destination]}</h2>
        <p className="cv-modal-desc">
          {editable
            ? "TabsPlus keeps the whole canvas with its source images and editable layers offline. Turn off Keep editable canvas to save a flattened copy of one area."
            : "Choose an area, crop, format, and output resolution."}
        </p>

        <div className="cv-dialog-fields">
          {exportName !== undefined && (
            <label className="cv-export-row">
              <span className="cv-export-row-label">
                {destination === "folder" ? "File name" : "Name"}
              </span>
              <input
                className="cv-field cv-flex-1"
                maxLength={destination === "folder" ? 100 : 300}
                value={exportName}
                onChange={(event) => onNameChange(event.target.value)}
              />
            </label>
          )}

          {destination === "saved" && (
            <label className="cv-label">
              <input
                type="checkbox"
                checked={keepEditable}
                onChange={(e) => setKeepEditable(e.target.checked)}
              />
              <span>Keep editable canvas</span>
            </label>
          )}

          {!editable && (
            <>
              {renderPreview && (
                <div className="cv-export-preview-wrap">
                  <div
                    ref={previewStageRef}
                    data-testid="export-crop-preview"
                    aria-label="Export preview"
                    className={`cv-export-preview-stage ${settings.format !== "jpeg" ? "cv-checkerboard-sm" : ""}`}
                    style={{
                      width: previewW,
                      height: previewH,
                      ...(settings.format === "jpeg" ? { background: settings.matte } : {}),
                    }}
                    onPointerDown={onPreviewPointerDown}
                    onPointerMove={onPreviewPointerMove}
                    onPointerUp={onPreviewPointerUp}
                    onPointerCancel={onPreviewPointerUp}
                  >
                    <canvas ref={previewCanvasRef} className="cv-export-preview-canvas" />
                    {cropBoxStyle && (
                      <div
                        data-testid="export-crop-box"
                        className="cv-export-crop-box"
                        style={cropBoxStyle}
                      >
                        {CORNERS.map((corner) => (
                          <span
                            key={corner}
                            onPointerDown={(event) => startResize(corner, event)}
                            className={`cv-export-crop-corner corner-${corner}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <label className="cv-export-row">
                <span className="cv-export-row-label">Area</span>
                <select
                  className="cv-field cv-flex-1"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value);
                    setCrop(null);
                    setCropPreset("full");
                  }}
                >
                  {regions.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="cv-export-row">
                <label className="cv-export-row cv-flex-1">
                  <span className="cv-export-row-label">Crop</span>
                  <select
                    className="cv-field cv-flex-1"
                    value={cropPreset}
                    onChange={(e) => applyPreset(e.target.value as ExportCropPreset)}
                  >
                    <option value="full">Full area</option>
                    {EXPORT_CROP_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>
                        {cropPresetLabel(preset)}
                      </option>
                    ))}
                  </select>
                </label>
                {crop && (
                  <button
                    type="button"
                    className="p-btn ghost"
                    onClick={() => {
                      setCrop(null);
                      setCropPreset("full");
                    }}
                  >
                    Reset crop
                  </button>
                )}
              </div>

              {crop && (
                <div className="cv-inline-wrap">
                  <NumberField
                    label="Left (px)"
                    value={activeRegion.x - baseRegion.x}
                    min={0}
                    max={Math.max(0, baseRegion.w - 1)}
                    onChange={(left) => updateCropField({ x: baseRegion.x + left })}
                    compact
                  />
                  <NumberField
                    label="Top (px)"
                    value={activeRegion.y - baseRegion.y}
                    min={0}
                    max={Math.max(0, baseRegion.h - 1)}
                    onChange={(top) => updateCropField({ y: baseRegion.y + top })}
                    compact
                  />
                  <NumberField
                    label="Crop width"
                    value={activeRegion.w}
                    min={1}
                    max={baseRegion.w}
                    onChange={(w) => updateCropField({ w })}
                    compact
                  />
                  <NumberField
                    label="Crop height"
                    value={activeRegion.h}
                    min={1}
                    max={baseRegion.h}
                    onChange={(h) => updateCropField({ h })}
                    compact
                  />
                </div>
              )}

              <label className="cv-export-row">
                <span className="cv-export-row-label">Format</span>
                <select
                  className="cv-field cv-flex-1"
                  value={settings.format}
                  onChange={(e) => change({ format: e.target.value as ExportSettings["format"] })}
                >
                  <option value="png">PNG · transparent, lossless</option>
                  <option value="jpeg">JPEG · compressed</option>
                  <option value="webp">WebP · compressed, transparent</option>
                </select>
              </label>

              <label className="cv-export-row">
                <span className="cv-export-row-label">Resolution</span>
                <select
                  className="cv-field cv-flex-1"
                  value={settings.size}
                  onChange={(e) => {
                    const nextSize = e.target.value as ExportSettings["size"];
                    change(nextSize === "custom" ? { size: "custom", width, height } : { size: nextSize });
                  }}
                >
                  <option value="100">Original resolution</option>
                  <option value="75">75% of original</option>
                  <option value="50">50% of original</option>
                  <option value="25">25% of original</option>
                  <option value="custom">Custom</option>
                </select>
              </label>

              <div className="cv-inline-wrap">
                <NumberField
                  label="Width (px)"
                  value={width}
                  min={1}
                  max={MAX_EXPORT_EDGE}
                  onChange={(w) =>
                    change({
                      size: "custom",
                      width: w,
                      height: settings.lock ? Math.max(1, Math.round(w / ratio)) : height,
                    })
                  }
                />
                <NumberField
                  label="Height (px)"
                  value={height}
                  min={1}
                  max={MAX_EXPORT_EDGE}
                  onChange={(h) =>
                    change({
                      size: "custom",
                      width: settings.lock ? Math.max(1, Math.round(h * ratio)) : width,
                      height: h,
                    })
                  }
                />
                <label className="cv-label">
                  <input
                    type="checkbox"
                    checked={settings.lock}
                    onChange={(e) => change({ lock: e.target.checked, width, height })}
                  />
                  <span>Lock aspect ratio</span>
                </label>
              </div>

              {(settings.format === "jpeg" || settings.format === "webp") && (
                <div className="cv-inline-wrap">
                  <NumberField
                    label="Quality (%)"
                    value={settings.quality}
                    min={1}
                    max={100}
                    onChange={(quality) => change({ quality })}
                  />
                  {settings.format === "jpeg" && (
                    <ColorField
                      label="Fill transparency with"
                      value={settings.matte}
                      onChange={(matte) => change({ matte })}
                    />
                  )}
                </div>
              )}

              <output className="cv-readout">
                {width} × {height} px
              </output>
            </>
          )}
        </div>

        {(!allowed || error) && (
          <p role="alert" className="cv-error-inline">
            {error || "Reduce the resolution. Exports can be up to 16,384 pixels per side and 32 megapixels."}
          </p>
        )}

        <div className="cv-modal-footer">
          <button type="button" className="p-btn" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="p-btn primary"
            onClick={() => onExport(activeRegion, width, height)}
            disabled={!allowed || busy || (destination === "folder" && !exportName?.trim())}
          >
            {busy ? "Exporting…" : ACTIONS[destination]}
          </button>
        </div>
      </div>
    </div>
  );
}
