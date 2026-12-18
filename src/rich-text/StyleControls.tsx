import * as React from "react";
import {
  BORDER_PRESETS,
  PADDING_PRESETS,
  clampPadding,
  nearestBorderWidth,
} from "./tiptap-utils";

export function BorderControls({
  borderWidth,
  borderColor,
  onBorderWidthChange,
  onBorderColorChange,
  compact = false,
}: {
  borderWidth: number;
  borderColor: string;
  onBorderWidthChange: (width: number) => void;
  onBorderColorChange: (color: string, field?: string) => void;
  compact?: boolean;
}) {
  const activeWidth = nearestBorderWidth(borderWidth);
  const colorFieldId = React.useId();

  return (
    <div className={`rt-style-group ${compact ? "is-compact" : ""}`} aria-label="Border">
      <span className="rt-style-label">Border</span>
      <div className="rt-pill-group" role="radiogroup" aria-label="Border thickness">
        {BORDER_PRESETS.map((preset) => {
          const active = activeWidth === preset.width;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`rt-pill-btn ${active ? "is-active" : ""}`}
              data-testid={`border-preset-${preset.id}`}
              onClick={() => onBorderWidthChange(preset.width)}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      {activeWidth > 0 && (
        <label className="rt-color-chip" title="Border color">
          <span className="sr-only">Border color</span>
          <input
            type="color"
            aria-label="Border color"
            data-testid="border-color-input"
            value={/^#[\da-f]{6}$/i.test(borderColor) ? borderColor : "#315da8"}
            onChange={(event) => onBorderColorChange(event.target.value, colorFieldId)}
          />
        </label>
      )}
    </div>
  );
}

export function PaddingControls({
  padding,
  onChange,
  compact = false,
  showSlider = true,
}: {
  padding: number;
  onChange: (px: number) => void;
  compact?: boolean;
  showSlider?: boolean;
}) {
  const safePadding = clampPadding(padding);

  return (
    <div className={`rt-style-group ${compact ? "is-compact" : ""}`} aria-label="Padding">
      <span className="rt-style-label">Padding</span>
      <div className="rt-pill-group" role="radiogroup" aria-label="Padding size">
        {PADDING_PRESETS.map((preset) => {
          const active = safePadding === preset.px;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={active}
              title={"title" in preset ? preset.title : preset.label}
              className={`rt-pill-btn ${active ? "is-active" : ""}`}
              data-testid={`padding-preset-${preset.id}`}
              onClick={() => onChange(preset.px)}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      {showSlider && (
        <input
          type="range"
          className="rt-range"
          aria-label="Inner padding slider"
          data-testid="padding-slider"
          min={0}
          max={32}
          step={2}
          value={safePadding}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      )}
    </div>
  );
}
