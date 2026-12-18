import * as React from "react";
import { clamp, type ExportFormat } from "./canvas";
import type { TextBox } from "./imageEditor";
import { DEFAULT_FONT_ID } from "../rich-text/fonts";
import { FontPicker } from "../rich-text/FontPicker";
import { BorderControls, PaddingControls } from "../rich-text/StyleControls";
import { FILL_STYLE_PRESETS, TEXT_SIZE_PRESETS, clampPadding } from "../rich-text/tiptap-utils";

export const PALETTE = ["#e5484d", "#315da8", "#f5b740", "#2f7a56", "#0a2540", "#ffffff"];
export const STROKES = [3, 6, 10];
export const CROP_PRESETS = [
  "free",
  "original",
  "16:9",
  "4:3",
  "3:2",
  "21:9",
  "9:16",
  "3:4",
  "2:3",
  "1:1",
  "4:5",
  "1.91:1",
  "custom",
] as const;
export type CropPreset = (typeof CROP_PRESETS)[number];

export function cropPresetLabel(preset: CropPreset): string {
  switch (preset) {
    case "free":
      return "Freeform";
    case "original":
      return "Original aspect ratio";
    case "custom":
      return "Custom";
    case "1:1":
      return "1:1 Square";
    case "4:5":
      return "4:5 Social portrait";
    case "1.91:1":
      return "1.91:1 Social landscape";
    case "9:16":
      return "9:16 Mobile / Stories";
    case "16:9":
      return "16:9 Widescreen";
    default:
      return preset;
  }
}

export function presetAspectRatio(
  preset: string,
  original?: { w: number; h: number } | null,
): number | null {
  if (preset === "free" || preset === "full") return null;
  if (preset === "original") return original && original.h > 0 ? original.w / original.h : null;
  const [a, b] = preset.split(":").map(Number);
  return a > 0 && b > 0 ? a / b : null;
}

export type ExportSize = "100" | "75" | "50" | "25" | "custom";
export interface ExportSettings {
  format: ExportFormat;
  size: ExportSize;
  width: number;
  height: number;
  lock: boolean;
  quality: number;
  matte: string;
}

export interface CanvasSettings {
  color: string;
  width: number;
  marker: number | null;
  box: TextBox | null;
  crop: CropPreset;
  customRatio: [number, number];
  checkerboard: boolean;
  background: string | null;
  export: ExportSettings;
}

export const DEFAULT_BOX: TextBox = {
  w: 320,
  h: 150,
  fontSize: 20,
  background: "#ffffff",
  opacity: 96,
  border: "#cbd5e1",
  borderWidth: 1,
  padding: 16,
  fontFamily: DEFAULT_FONT_ID,
  borderRadius: 10,
};

const DEFAULT_SETTINGS: CanvasSettings = {
  color: "#0a2540",
  width: STROKES[1],
  marker: null,
  box: null,
  crop: "free",
  customRatio: [1, 1],
  checkerboard: true,
  background: null,
  export: {
    format: "png",
    size: "100",
    width: 1200,
    height: 800,
    lock: true,
    quality: 90,
    matte: "#ffffff",
  },
};

const SETTINGS_KEY = "tabsplus.canvas.settings.v2";

export function useCanvasSettings() {
  const [settings, setSettings] = React.useState<CanvasSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
      if (saved && typeof saved === "object") {
        return {
          ...DEFAULT_SETTINGS,
          ...saved,
          box: saved.box ? { ...DEFAULT_BOX, ...saved.box } : null,
          export: { ...DEFAULT_SETTINGS.export, ...saved.export },
        };
      }
    } catch {
      // storage unavailable
    }
    return DEFAULT_SETTINGS;
  });
  React.useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // storage unavailable
    }
  }, [settings]);
  return [settings, setSettings] as const;
}

export function NumberField({
  label,
  value,
  min,
  max,
  onChange,
  compact = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  compact?: boolean;
}) {
  return (
    <label className="cv-label">
      <span>{label}</span>
      <input
        key={value}
        className={`cv-field ${compact ? "cv-num-sm" : "cv-num"}`}
        type="number"
        defaultValue={value}
        min={min}
        max={max}
        onBlur={(event) => {
          const num = event.target.valueAsNumber;
          const next = Number.isFinite(num) ? clamp(Math.round(num), min, max) : value;
          event.target.value = String(next);
          if (next !== value) onChange(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

/**
 * A color picker reports every step of a drag. `field` identifies this
 * picker so callers can group one drag into a single undo step.
 */
export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string, field: string) => void;
}) {
  const field = React.useId();
  return (
    <label className="cv-label">
      <span>{label}</span>
      <input
        className="cv-color"
        type="color"
        value={/^#[\da-f]{6}$/i.test(value) ? value : "#0a2540"}
        onChange={(event) => onChange(event.target.value, field)}
      />
    </label>
  );
}

function nearestFillPreset(opacity: number): "none" | "soft" | "solid" {
  if (opacity <= 5) return "none";
  if (opacity < 95) return "soft";
  return "solid";
}

function nearestTextSize(fontSize: number): number {
  let best: number = TEXT_SIZE_PRESETS[1].px;
  let dist = Infinity;
  for (const preset of TEXT_SIZE_PRESETS) {
    const d = Math.abs(preset.px - fontSize);
    if (d < dist) {
      dist = d;
      best = preset.px;
    }
  }
  return best;
}

/**
 * Visual, number-free Text box controls (Font, Text scale, Fill, Border & Border Color, Padding).
 * Box position & dimensions are controlled directly on the canvas with crop-style 8-handle manipulation.
 */
export function TextBoxControls({
  value,
  onChange,
}: {
  value: TextBox;
  onChange: (box: TextBox, field?: string) => void;
}) {
  const activeFill = nearestFillPreset(value.opacity);
  const activeSize = nearestTextSize(value.fontSize);
  const fillFieldId = React.useId();

  return (
    <div className="cv-text-controls" data-testid="text-box-controls">
      <FontPicker
        value={value.fontFamily ?? DEFAULT_FONT_ID}
        ariaLabel="Text font family"
        testId="canvas-font-picker"
        onChange={(fontFamily) => onChange({ ...value, fontFamily })}
      />

      <div className="rt-style-group" aria-label="Text scale">
        <span className="rt-style-label">Size</span>
        <div className="rt-pill-group" role="radiogroup" aria-label="Text size">
          {TEXT_SIZE_PRESETS.map((preset) => {
            const active = activeSize === preset.px;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`rt-pill-btn ${active ? "is-active" : ""}`}
                data-testid={`text-size-${preset.id}`}
                onClick={() => onChange({ ...value, fontSize: preset.px })}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rt-style-group" aria-label="Background fill">
        <span className="rt-style-label">Fill</span>
        <div className="rt-pill-group" role="radiogroup" aria-label="Box fill style">
          {FILL_STYLE_PRESETS.map((preset) => {
            const active = activeFill === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`rt-pill-btn ${active ? "is-active" : ""}`}
                data-testid={`fill-preset-${preset.id}`}
                onClick={() =>
                  onChange({
                    ...value,
                    opacity: preset.opacity,
                    borderRadius: value.borderRadius ?? 10,
                  })
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {value.opacity > 0 && (
          <label className="rt-color-chip" title="Fill color">
            <span className="sr-only">Box fill color</span>
            <input
              type="color"
              aria-label="Box fill color"
              data-testid="fill-color-input"
              value={/^#[\da-f]{6}$/i.test(value.background) ? value.background : "#ffffff"}
              onChange={(event) => onChange({ ...value, background: event.target.value }, fillFieldId)}
            />
          </label>
        )}
      </div>

      <BorderControls
        borderWidth={value.borderWidth}
        borderColor={value.border}
        onBorderWidthChange={(borderWidth) =>
          onChange({
            ...value,
            borderWidth,
            borderRadius: value.borderRadius ?? 10,
          })
        }
        onBorderColorChange={(border, field) => onChange({ ...value, border }, field)}
      />

      <PaddingControls
        padding={clampPadding(value.padding ?? 16)}
        onChange={(padding) => onChange({ ...value, padding })}
      />
    </div>
  );
}
