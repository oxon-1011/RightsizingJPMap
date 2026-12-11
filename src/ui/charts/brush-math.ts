// ブラシの画素の範囲と、ビンの番号の範囲の変換（純関数）。

/** ビンの番号の範囲。両端を含む */
export type BinRange = readonly [number, number];

/** ブラシで選んだ範囲。横だけのブラシでは、y は使わない */
export type BinSelection = { readonly x: BinRange; readonly y: BinRange };

/** 画素の矩形。[[左, 上], [右, 下]] */
export type PixelRect = readonly [readonly [number, number], readonly [number, number]];

/** 画素の範囲を、いちばん近いビンの境界に合わせて、ビンの番号の範囲にする。少なくとも1つのビンを含む */
export const toBinRange = (lo: number, hi: number, size: number, count: number): BinRange => {
  const from = Math.max(0, Math.min(count - 1, Math.round((lo / size) * count)));
  const to = Math.max(from, Math.min(count - 1, Math.round((hi / size) * count) - 1));
  return [from, to];
};

/** ビンの番号の範囲を、画素の範囲にする */
export const toPixelRange = (
  [from, to]: BinRange,
  size: number,
  count: number,
): [number, number] => [(from * size) / count, ((to + 1) * size) / count];

export type BrushGrid = {
  readonly width: number;
  readonly height: number;
  readonly nx: number;
  readonly ny: number;
  /** y のビンを、下から上へ数える（グラフの縦軸の向き） */
  readonly flipY: boolean;
};

/** 画素の矩形を、ビンの範囲にする */
export const rectToSelection = (rect: PixelRect, grid: BrushGrid): BinSelection => {
  const [[x0, y0], [x1, y1]] = rect;
  const { width, height, nx, ny, flipY } = grid;
  return {
    x: toBinRange(x0, x1, width, nx),
    y: flipY ? toBinRange(height - y1, height - y0, height, ny) : toBinRange(y0, y1, height, ny),
  };
};

/** ビンの範囲を、画素の矩形にする */
export const selectionToRect = (selection: BinSelection, grid: BrushGrid): PixelRect => {
  const { width, height, nx, ny, flipY } = grid;
  const [x0, x1] = toPixelRange(selection.x, width, nx);
  const [a, b] = toPixelRange(selection.y, height, ny);
  return flipY
    ? [
        [x0, height - b],
        [x1, height - a],
      ]
    : [
        [x0, a],
        [x1, b],
      ];
};

export const sameSelection = (a: BinSelection | null, b: BinSelection | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.x[0] === b.x[0] &&
    a.x[1] === b.x[1] &&
    a.y[0] === b.y[0] &&
    a.y[1] === b.y[1]);
