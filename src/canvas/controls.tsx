import * as React from "react";
import { clamp, type ExportFormat } from "./canvas";
import type { TextBox } from "./imageEditor";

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
  w: 260,
  h: 110,
  fontSize: 24,
  background: "#0a2540",
  opacity: 0,
  border: "#315da8",
  borderWidth: 0,
};

const DEFAULT_SETTINGS: CanvasSettings = {
  color: PALETTE[0],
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

const SETTINGS_KEY = "tabsplus.canvas.settings.v1";

export function useCanvasSettings() {
  const [settings, setSettings] = React.useState<CanvasSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
      if (saved && typeof saved === "object") {
        return {
          ...DEFAULT_SETTINGS,
          ...saved,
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
        value={value}
        onChange={(event) => onChange(event.target.value, field)}
      />
    </label>
  );
}

export function TextBoxControls({
  value,
  onChange,
}: {
  value: TextBox;
  onChange: (box: TextBox, field?: string) => void;
}) {
  return (
    <>
      <NumberField label="Box width" value={value.w} min={20} max={16384} onChange={(w) => onChange({ ...value, w })} />
      <NumberField label="Box height" value={value.h} min={20} max={16384} onChange={(h) => onChange({ ...value, h })} />
      <NumberField label="Text size" value={value.fontSize} min={8} max={600} onChange={(fontSize) => onChange({ ...value, fontSize })} />
      <ColorField label="Box fill" value={value.background} onChange={(background, field) => onChange({ ...value, background }, field)} />
      <NumberField label="Fill opacity (%)" value={value.opacity} min={0} max={100} onChange={(opacity) => onChange({ ...value, opacity })} />
      <ColorField label="Border color" value={value.border} onChange={(border, field) => onChange({ ...value, border }, field)} />
      <NumberField label="Border width" value={value.borderWidth} min={0} max={50} onChange={(borderWidth) => onChange({ ...value, borderWidth })} />
    </>
  );
}
