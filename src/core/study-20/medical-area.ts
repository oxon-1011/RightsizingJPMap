// 二次医療圏の境界。市町村の形（ベースデータの admin_geom の WKB）を圏域ごとにまとめ、地図に描く線と、名前を置く位置を求める。
// 市町村の形は、隣どうしの辺の座標が完全に一致するように簡略化してある（pipeline/README.md）。
// そのため、図形の和を計算しなくても、両側の圏域が違う辺を選ぶだけで、圏域の境界になる。
// 図形の和を計算できる DuckDB の spatial 拡張は約 23.6MB あり、このためだけに読み込むには大きい。

import type { BBox } from "../data/schema";
import { err, ok, type Result } from "../result";

/** 経度、緯度の順 */
export type Position = readonly [number, number];
/** 閉じた輪。はじめと終わりの点は同じである */
export type Ring = readonly Position[];
/** 1つめが外側の輪、2つめからが穴 */
export type Polygon = readonly Ring[];

/** 圏域の名前を付けた、市町村の形 */
export type AreaShape = { readonly area: string; readonly polygons: readonly Polygon[] };

export type MedicalAreas = {
  /** 圏域の境界の線。県の外周も含む */
  readonly lines: readonly (readonly Position[])[];
  readonly areas: readonly MedicalArea[];
};

export type MedicalArea = {
  /** 圏域の名前（「佐久」など） */
  readonly name: string;
  /** 名前を置く位置（圏域の重心） */
  readonly position: Position;
  /** 圏域が収まる範囲。西、南、東、北 */
  readonly bounds: BBox;
  /** 圏域の外周の線 */
  readonly outline: readonly (readonly Position[])[];
};

const WKB_POLYGON = 3;
const WKB_MULTI_POLYGON = 6;

/** WKB の Polygon か MultiPolygon を読む。ほかの種類と、途中で切れたデータはエラーにする */
export const polygonsFromWkb = (bytes: Uint8Array): Result<readonly Polygon[], string> => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  const header = (): { readonly little: boolean; readonly type: number } => {
    const little = view.getUint8(offset) === 1;
    const type = view.getUint32(offset + 1, little);
    offset += 5;
    return { little, type };
  };
  const count = (little: boolean): number => {
    const n = view.getUint32(offset, little);
    offset += 4;
    return n;
  };
  const polygon = (little: boolean): Polygon => {
    const rings: Ring[] = [];
    for (let left = count(little); left > 0; left--) {
      const ring: Position[] = [];
      for (let points = count(little); points > 0; points--) {
        ring.push([view.getFloat64(offset, little), view.getFloat64(offset + 8, little)]);
        offset += 16;
      }
      rings.push(ring);
    }
    return rings;
  };
  try {
    const { little, type } = header();
    if (type === WKB_POLYGON) return ok([polygon(little)]);
    if (type !== WKB_MULTI_POLYGON) return err(`WKB の種類が違う: ${type}`);
    const polygons: Polygon[] = [];
    for (let left = count(little); left > 0; left--) {
      const part = header();
      if (part.type !== WKB_POLYGON) return err(`WKB の中の種類が違う: ${part.type}`);
      polygons.push(polygon(part.little));
    }
    return ok(polygons);
  } catch (e) {
    // DataView は、範囲の外を読むと RangeError を投げる
    if (e instanceof RangeError) return err("WKB が途中で切れている");
    throw e;
  }
};

const pointKey = ([x, y]: Position): string => `${x},${y}`;

type Edge = { readonly from: Position; readonly to: Position };

/** 圏域の境界になる辺。両側の圏域が違う辺と、片側にしか市町村がない辺（県の外周）である */
const boundaryEdges = (shapes: readonly AreaShape[]): readonly Edge[] => {
  const edges = new Map<string, Edge & { readonly area: string }>();
  const inner = new Set<string>();
  for (const { area, polygons } of shapes) {
    for (const ring of polygons.flat()) {
      for (let i = 1; i < ring.length; i++) {
        const from = ring[i - 1];
        const to = ring[i];
        if (from === undefined || to === undefined) continue;
        const a = pointKey(from);
        const b = pointKey(to);
        if (a === b) continue;
        const key = a < b ? `${a};${b}` : `${b};${a}`;
        const seen = edges.get(key);
        if (seen === undefined) edges.set(key, { from, to, area });
        else if (seen.area === area) inner.add(key);
      }
    }
  }
  return [...edges].flatMap(([key, edge]) => (inner.has(key) ? [] : [edge]));
};

/**
 * 辺を、端から端までの線につなぐ。3つ以上の辺が集まる点（圏域の境が分かれる点）で切る。
 * つながずに短い線のまま渡すと、MapLibre が低い縮尺で、短い線を省いてしまう。
 */
const chain = (edges: readonly Edge[]): readonly (readonly Position[])[] => {
  const touching = new Map<string, number[]>();
  edges.forEach(({ from, to }, i) => {
    for (const key of [pointKey(from), pointKey(to)]) {
      const list = touching.get(key);
      if (list === undefined) touching.set(key, [i]);
      else list.push(i);
    }
  });
  const used = new Set<number>();
  const walk = (start: Position, first: number): readonly Position[] => {
    const line: Position[] = [start];
    let at = start;
    let next: number | undefined = first;
    while (next !== undefined) {
      const edge = edges[next];
      if (edge === undefined) break;
      used.add(next);
      at = pointKey(edge.from) === pointKey(at) ? edge.to : edge.from;
      line.push(at);
      const around: readonly number[] = touching.get(pointKey(at)) ?? [];
      next = around.length === 2 ? around.find((i) => !used.has(i)) : undefined;
    }
    return line;
  };
  const lines: (readonly Position[])[] = [];
  // 先に、分かれる点から出る線をたどる。残るのは、どこでも分かれない輪だけになる
  edges.forEach(({ from, to }, i) => {
    for (const end of [from, to]) {
      if (!used.has(i) && touching.get(pointKey(end))?.length !== 2) lines.push(walk(end, i));
    }
  });
  edges.forEach(({ from }, i) => {
    if (!used.has(i)) lines.push(walk(from, i));
  });
  return lines;
};

/** 輪の面積の2倍（符号なし）と、重心 */
const ringMoment = (
  ring: Ring,
): { readonly area: number; readonly x: number; readonly y: number } => {
  // 桁落ちを避けるため、はじめの点を原点に取る
  const [ox, oy] = ring[0] ?? [0, 0];
  let area = 0;
  let mx = 0;
  let my = 0;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1] ?? [ox, oy];
    const [bx, by] = ring[i] ?? [ox, oy];
    const cross = (ax - ox) * (by - oy) - (bx - ox) * (ay - oy);
    area += cross;
    mx += (ax + bx - 2 * ox) * cross;
    my += (ay + by - 2 * oy) * cross;
  }
  return area === 0
    ? { area: 0, x: ox, y: oy }
    : { area: Math.abs(area), x: ox + mx / (3 * area), y: oy + my / (3 * area) };
};

/** 圏域の重心。面積のない形では null */
const centroidOf = (polygons: readonly Polygon[]): Position | null => {
  let area = 0;
  let x = 0;
  let y = 0;
  for (const polygon of polygons) {
    polygon.forEach((ring, i) => {
      const moment = ringMoment(ring);
      const signed = i === 0 ? moment.area : -moment.area;
      area += signed;
      x += moment.x * signed;
      y += moment.y * signed;
    });
  }
  return area > 0 ? [x / area, y / area] : null;
};

const boundsOf = (polygons: readonly Polygon[]): BBox => {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of polygons.flat(2)) {
    west = Math.min(west, x);
    south = Math.min(south, y);
    east = Math.max(east, x);
    north = Math.max(north, y);
  }
  return [west, south, east, north];
};

/** 市町村の形を圏域ごとにまとめ、境界の線と、圏域ごとの名前の位置、範囲、外周を求める */
export const medicalAreasOf = (shapes: readonly AreaShape[]): MedicalAreas => ({
  lines: chain(boundaryEdges(shapes)),
  areas: [...new Set(shapes.map((s) => s.area))].flatMap((name) => {
    const own = shapes.filter((s) => s.area === name);
    const polygons = own.flatMap((s) => s.polygons);
    const position = centroidOf(polygons);
    return position === null
      ? []
      : [{ name, position, bounds: boundsOf(polygons), outline: chain(boundaryEdges(own)) }];
  }),
});

/** 問い合わせ（sql.ts の medicalAreasSql）の結果の行を、圏域の名前を付けた形にする */
export const areaShapesFromRows = (
  rows: readonly Readonly<Record<string, unknown>>[],
): Result<readonly AreaShape[], string> => {
  const shapes: AreaShape[] = [];
  for (const { code, area, geometry } of rows) {
    if (typeof area !== "string") return err(`二次医療圏の分からない市町村がある: ${String(code)}`);
    if (!(geometry instanceof Uint8Array)) return err(`市町村の形がない: ${String(code)}`);
    const polygons = polygonsFromWkb(geometry);
    if (!polygons.ok) return err(`${polygons.error}（${String(code)}）`);
    shapes.push({ area, polygons: polygons.value });
  }
  return ok(shapes);
};
