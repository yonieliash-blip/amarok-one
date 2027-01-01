import { describe, expect, it } from "vitest";
import { parseSignatureData, signaturePointFromBounds } from "./signature-strokes";

describe("work report signatures", () => {
  const bounds = { left: 20, top: 100, width: 320, height: 180 };

  it("maps touches to the existing signature coordinate format on mobile", () => {
    expect(signaturePointFromBounds(180, 190, bounds)).toEqual({ x: 500, y: 160 });
    expect(signaturePointFromBounds(20, 100, bounds)).toEqual({ x: 0, y: 0 });
    expect(signaturePointFromBounds(340, 280, bounds)).toEqual({ x: 1000, y: 320 });
  });

  it("clamps captured pointers that leave the signing area", () => {
    expect(signaturePointFromBounds(-10, 500, bounds)).toEqual({ x: 0, y: 320 });
  });

  it("ignores unusable bounds and non-finite coordinates", () => {
    expect(signaturePointFromBounds(20, 100, { ...bounds, width: 0 })).toBeNull();
    expect(signaturePointFromBounds(Number.NaN, 100, bounds)).toBeNull();
  });

  it("preserves existing serialized signatures and handles empty or malformed values", () => {
    const strokes = [
      [
        { x: 1, y: 2 },
        { x: 1000, y: 320 },
      ],
    ];
    expect(parseSignatureData(JSON.stringify(strokes))).toEqual(strokes);
    expect(parseSignatureData(null)).toEqual([]);
    expect(parseSignatureData("invalid")).toEqual([]);
    expect(parseSignatureData('[[],[null,{"x":1,"y":2}]]')).toEqual([[{ x: 1, y: 2 }]]);
  });
});
