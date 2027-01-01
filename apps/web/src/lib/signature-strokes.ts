export interface SignaturePoint {
  x: number;
  y: number;
}

export type SignatureStroke = SignaturePoint[];

export function parseSignatureData(value: string | null): SignatureStroke[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(Array.isArray)
      .map((stroke) =>
        stroke.filter(
          (point): point is SignaturePoint =>
            typeof point === "object" &&
            point !== null &&
            typeof (point as SignaturePoint).x === "number" &&
            typeof (point as SignaturePoint).y === "number",
        ),
      )
      .filter((stroke) => stroke.length > 0);
  } catch {
    return [];
  }
}

// The stored signature uses the same 1000 x 320 coordinate system as existing reports.
export function signaturePointFromBounds(
  clientX: number,
  clientY: number,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
): SignaturePoint | null {
  if (bounds.width <= 0 || bounds.height <= 0) return null;
  const x = ((clientX - bounds.left) / bounds.width) * 1000;
  const y = ((clientY - bounds.top) / bounds.height) * 320;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.max(0, Math.min(1000, x)),
    y: Math.max(0, Math.min(320, y)),
  };
}
