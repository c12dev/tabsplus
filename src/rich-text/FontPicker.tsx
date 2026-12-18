import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { GOOGLE_FONTS, getBundledFont } from "./fonts";

export function FontPicker({
  value,
  onChange,
  ariaLabel = "Font family",
  compact = false,
  testId,
}: {
  value: string;
  onChange: (fontId: string) => void;
  ariaLabel?: string;
  compact?: boolean;
  testId?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const selected = getBundledFont(value);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={`rt-font-picker ${compact ? "is-compact" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="rt-font-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={testId}
        style={{ fontFamily: selected.cssFamily }}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="rt-font-trigger-name">{selected.name}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      {open && (
        <div
          className="rt-font-menu"
          role="listbox"
          aria-label={ariaLabel}
          data-testid={testId ? `${testId}-menu` : undefined}
        >
          {GOOGLE_FONTS.map((font) => {
            const isSelected = font.id === selected.id;
            return (
              <button
                key={font.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-font-id={font.id}
                className={`rt-font-option ${isSelected ? "is-selected" : ""}`}
                style={{ fontFamily: font.cssFamily }}
                onClick={() => {
                  onChange(font.id);
                  setOpen(false);
                }}
              >
                <span className="rt-font-option-label">{font.name}</span>
                {isSelected && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
