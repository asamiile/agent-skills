// Catalog watermark for Remotion compositions. Skill: remotion:remotion-catalog-previews.
//
// Add <CatalogWatermark /> inside the wrapper (HOC or shell component) that
// every composition already goes through, so no composition can miss it.
// It renders only when the bundle was built for the catalog
// (REMOTION_PREVIEW_WATERMARK=1), so normal renders and the Studio never show it.
import React from "react";
import { AbsoluteFill } from "remotion";

export const isCatalogPreview = (): boolean => process.env.REMOTION_PREVIEW_WATERMARK === "1";

// Faint on purpose: it labels the preview without hiding the work. Low
// resolution and length are what protect it. Sized in vh so it scales with
// the composition; repeated diagonally so cropping cannot remove it.
export const CatalogWatermark: React.FC<{ text?: string }> = ({ text = "PREVIEW" }) => {
  if (!isCatalogPreview()) return null;
  const line = Array.from({ length: 3 }, () => text).join(" ");
  return (
    <AbsoluteFill
      style={{ zIndex: 2, pointerEvents: "none", overflow: "hidden", alignItems: "center", justifyContent: "center" }}
    >
      <div style={{ transform: "rotate(-24deg)", display: "flex", flexDirection: "column", alignItems: "center", gap: "4vh" }}>
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            style={{
              fontFamily: "Arial, Helvetica, sans-serif", // a font every runner has
              fontWeight: 900,
              fontSize: "16vh",
              letterSpacing: "0.12em",
              whiteSpace: "nowrap",
              color: "rgba(255, 255, 255, 0.08)",
              WebkitTextStroke: "0.3vh rgba(0, 0, 0, 0.08)", // stays visible on white backgrounds
              marginLeft: row === 1 ? "30vh" : 0,
            }}
          >
            {line}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// Example wrapper: the composition on layer 1, the watermark above it.
// Catalog frames are JPEG, so transparent compositions also need a backdrop
// (a neutral color or the Studio preview background) on layer 0.
export function withCatalogWatermark<P extends object>(Inner: React.FC<P>): React.FC<P> {
  const Wrapped: React.FC<P> = (props) =>
    isCatalogPreview() ? (
      <AbsoluteFill>
        <AbsoluteFill style={{ zIndex: 1 }}>
          <Inner {...props} />
        </AbsoluteFill>
        <CatalogWatermark />
      </AbsoluteFill>
    ) : (
      <Inner {...props} />
    );
  Wrapped.displayName = `CatalogWatermark(${Inner.displayName || Inner.name || "Component"})`;
  return Wrapped;
}
