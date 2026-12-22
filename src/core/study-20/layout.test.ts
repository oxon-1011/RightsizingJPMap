import { describe, expect, it } from "vitest";
import { mapPaddingOf, PANEL_EASING_CSS, PANELS_OPEN, panelEasing } from "./layout";

describe("mapPaddingOf", () => {
  it("開いている列の幅だけを、地図の余白にする", () => {
    const open = mapPaddingOf(PANELS_OPEN, 1200);
    expect(open.left).toBeCloseTo(200);
    expect(open.right).toBeCloseTo(400);
    expect(mapPaddingOf({ left: false, right: true }, 1200)).toMatchObject({ left: 0 });
    expect(mapPaddingOf({ left: false, right: false }, 1200)).toEqual({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
  });
});

describe("panelEasing", () => {
  it("CSS の3次ベジェ曲線と同じ動きをする", () => {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (PANEL_EASING_CSS.match(/[\d.]+/g) ?? []).map(Number);
    const bezier = (a: number, b: number, t: number): number =>
      3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
    for (const t of [0, 0.1, 0.35, 0.5, 0.8, 1]) {
      expect(bezier(x1, x2, t)).toBeCloseTo(t, 4);
      expect(bezier(y1, y2, t)).toBeCloseTo(panelEasing(t), 4);
    }
  });
});
