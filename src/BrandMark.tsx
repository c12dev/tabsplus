import * as React from "react";

/**
 * Standalone TabsPlus vector brand mark.
 */
export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  const gradId = React.useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gradId} x1="24" y1="20" x2="232" y2="236" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E6FF2" />
          <stop offset="100%" stopColor="#5B4FD6" />
        </linearGradient>
      </defs>
      <rect x="12" y="12" width="232" height="232" rx="56" fill={`url(#${gradId})`} />
      <path
        d="M120 72C120 62.059 128.059 54 138 54H190C199.941 54 208 62.059 208 72V92H120V72Z"
        fill="#FFFFFF"
        fillOpacity="0.34"
      />
      <path
        d="M48 74C48 62.954 56.954 54 68 54H116C125.941 54 134 62.059 134 72V82H188C199.046 82 208 90.954 208 102V182C208 193.046 199.046 202 188 202H68C56.954 202 48 193.046 48 182V74Z"
        fill="#FFFFFF"
        fillOpacity="0.97"
      />
      <rect x="118" y="108" width="20" height="68" rx="10" fill="#1E6FF2" />
      <rect x="94" y="132" width="68" height="20" rx="10" fill="#1E6FF2" />
    </svg>
  );
}

export function BrandWordmark({ size = 24 }: { size?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 650, letterSpacing: "-0.02em" }}>
      <BrandMark size={size} />
      <span>TabsPlus</span>
    </span>
  );
}
