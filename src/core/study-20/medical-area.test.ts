import { describe, expect, it } from "vitest";
import {
  type AreaShape,
  areaShapesFromRows,
  medicalAreasOf,
  type Polygon,
  type Position,
  polygonsFromWkb,
} from "./medical-area";

/** WKB（リトルエンディアン）の MultiPolygon を組み立てる */
const wkbOf = (polygons: readonly Polygon[], little = true): Uint8Array => {
  const parts: number[] = [];
  const u32 = (n: number) => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, n, little);
    parts.push(...bytes);
  };
  const f64 = (n: number) => {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, n, little);
    parts.push(...bytes);
  };
  const order = little ? 1 : 0;
  parts.push(order);
  u32(6);
  u32(polygons.length);
  for (const rings of polygons) {
    parts.push(order);
    u32(3);
    u32(rings.length);
    for (const ring of rings) {
      u32(ring.length);
      for (const [x, y] of ring) {
        f64(x);
        f64(y);
      }
    }
  }
  return Uint8Array.from(parts);
};

/** 左下の角が (x, y) で、一辺が 1 の正方形 */
const square = (x: number, y: number): Polygon => [
  [
    [x, y],
    [x + 1, y],
    [x + 1, y + 1],
    [x, y + 1],
    [x, y],
  ],
];

/** 線の辺を、向きによらない文字列の集まりにする */
const edgesOf = (lines: readonly (readonly Position[])[]): readonly string[] =>
  lines
    .flatMap((line) =>
      line.slice(1).map((to, i) =>
        [line[i] ?? to, to]
          .map(([x, y]) => `${x},${y}`)
          .sort()
          .join(" "),
      ),
    )
    .sort();

describe("polygonsFromWkb", () => {
  it("MultiPolygon を、どちらのバイト順でも読む", () => {
    const polygons = [square(0, 0), square(5, 5)];
    expect(polygonsFromWkb(wkbOf(polygons))).toEqual({ ok: true, value: polygons });
    expect(polygonsFromWkb(wkbOf(polygons, false))).toEqual({ ok: true, value: polygons });
  });

  it("途中で切れたデータと、ほかの種類の図形は、理由を返して受け付けない", () => {
    expect(polygonsFromWkb(wkbOf([square(0, 0)]).subarray(0, 40)).ok).toBe(false);
    expect(polygonsFromWkb(new Uint8Array()).ok).toBe(false);
    // 点（種類 1）
    expect(polygonsFromWkb(Uint8Array.of(1, 1, 0, 0, 0)).ok).toBe(false);
  });
});

describe("medicalAreasOf", () => {
  // 左から、A、A、B の圏域の正方形が横に3つ並ぶ
  const shapes: readonly AreaShape[] = [
    { area: "A", polygons: [square(0, 0)] },
    { area: "A", polygons: [square(1, 0)] },
    { area: "B", polygons: [square(2, 0)] },
  ];

  it("同じ圏域の市町村の間の辺を除き、圏域の境と外周の辺を1回ずつ残す", () => {
    const edges = edgesOf(medicalAreasOf(shapes).lines);
    expect(edges).toHaveLength(9);
    expect(new Set(edges).size).toBe(9);
    // A と A の間の辺はなく、A と B の間の辺はある
    expect(edges).not.toContain("1,0 1,1");
    expect(edges).toContain("2,0 2,1");
  });

  it("辺は、境が分かれる点から分かれる点までの1本の線につなぐ", () => {
    // 分かれる点は (2, 0) と (2, 1)。A の側、B の側、間の線の3本になる
    const { lines } = medicalAreasOf(shapes);
    expect(lines.map((line) => line.length).sort()).toEqual([2, 4, 6]);
  });

  it("どこでも分かれない境は、閉じた1本の線にする", () => {
    const { lines } = medicalAreasOf([{ area: "A", polygons: [square(0, 0)] }]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveLength(5);
    expect(lines[0]?.[0]).toEqual(lines[0]?.at(-1));
  });

  it("圏域の名前は、圏域の重心に1つずつ置く", () => {
    const { areas } = medicalAreasOf(shapes);
    expect(areas.map((a) => a.name)).toEqual(["A", "B"]);
    expect(areas[0]?.position[0]).toBeCloseTo(1, 9);
    expect(areas[0]?.position[1]).toBeCloseTo(0.5, 9);
    expect(areas[1]?.position[0]).toBeCloseTo(2.5, 9);
  });

  it("圏域ごとに、範囲と、内側の境を含まない外周を求める", () => {
    const [a] = medicalAreasOf(shapes).areas;
    expect(a?.bounds).toEqual([0, 0, 2, 1]);
    expect(a?.outline).toHaveLength(1);
    const edges = edgesOf(a?.outline ?? []);
    expect(edges).toHaveLength(6);
    expect(edges).not.toContain("1,0 1,1");
  });
});

describe("areaShapesFromRows", () => {
  it("圏域の分からない市町村があれば、理由を返して受け付けない", () => {
    const geometry = wkbOf([square(0, 0)]);
    expect(areaShapesFromRows([{ code: "20201", area: "長野", geometry }])).toEqual({
      ok: true,
      value: [{ area: "長野", polygons: [square(0, 0)] }],
    });
    expect(areaShapesFromRows([{ code: "20201", area: null, geometry }]).ok).toBe(false);
    expect(areaShapesFromRows([{ code: "20201", area: "長野", geometry: null }]).ok).toBe(false);
  });
});
