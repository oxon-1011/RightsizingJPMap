import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type BrushGrid,
  rectToSelection,
  sameSelection,
  selectionToRect,
  toBinRange,
  toPixelRange,
} from "./brush-math";

describe("toBinRange", () => {
  it("画素の範囲を、いちばん近いビンの境界に合わせる", () => {
    // 幅 300、30 ビン（1ビンは 10）
    expect(toBinRange(98, 204, 300, 30)).toEqual([10, 19]);
    expect(toBinRange(0, 300, 300, 30)).toEqual([0, 29]);
    expect(toBinRange(104, 106, 300, 30)).toEqual([10, 10]);
    expect(toBinRange(296, 300, 300, 30)).toEqual([29, 29]);
  });

  it("ビンの範囲を画素に直して戻すと、もとの範囲になる", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }),
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.nat(59),
        fc.nat(59),
        (count, size, a, b) => {
          const from = Math.min(a, b) % count;
          const to = Math.max(from, Math.max(a, b) % count);
          const [lo, hi] = toPixelRange([from, to], size, count);
          expect(toBinRange(lo, hi, size, count)).toEqual([from, to]);
        },
      ),
    );
  });
});

describe("rectToSelection と selectionToRect", () => {
  const grid: BrushGrid = { width: 300, height: 200, nx: 30, ny: 20, flipY: true };

  it("縦は、下から上へ数える", () => {
    // 画素の上端 0〜50 は、上の5つのビン（15〜19）
    expect(
      rectToSelection(
        [
          [0, 0],
          [100, 50],
        ],
        grid,
      ),
    ).toEqual({ x: [0, 9], y: [15, 19] });
    expect(selectionToRect({ x: [0, 9], y: [15, 19] }, grid)).toEqual([
      [0, 0],
      [100, 50],
    ]);
  });

  it("flipY が false なら、上から下へ数える", () => {
    expect(
      rectToSelection(
        [
          [0, 0],
          [100, 50],
        ],
        { ...grid, flipY: false },
      ),
    ).toEqual({
      x: [0, 9],
      y: [0, 4],
    });
  });
});

describe("sameSelection", () => {
  it("両端が同じなら、同じとみなす", () => {
    expect(sameSelection(null, null)).toBe(true);
    expect(sameSelection({ x: [1, 2], y: [0, 0] }, { x: [1, 2], y: [0, 0] })).toBe(true);
    expect(sameSelection({ x: [1, 2], y: [0, 0] }, { x: [1, 3], y: [0, 0] })).toBe(false);
    expect(sameSelection(null, { x: [1, 2], y: [0, 0] })).toBe(false);
  });
});
