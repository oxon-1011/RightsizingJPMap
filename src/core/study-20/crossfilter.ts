// クロスフィルター。条件はビューごとに1つで、AND でつなぐ。
// 各ビューの集計には、そのビュー自身の条件を当てない（範囲を動かしても、自分の棒の形は変わらない）。
// メッシュの表を1回なめて、メッシュごとの合否、グラフごとの値、集計値をまとめて求める。

import type { MeshTable } from "./mesh-table";
import { type BinRange, binColumn, VAR_KEYS, VARS, type VarKey } from "./vars";

/** 地図の矩形。メッシュの中心がこの中にあれば、条件を満たす */
export type GeoBox = {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
};

export type Clauses = {
  /** ヒストグラムの範囲 */
  readonly ranges: Readonly<Record<VarKey, BinRange | null>>;
  /** 散布図の矩形。x と y は、散布図の横と縦の変数のビンの範囲 */
  readonly scatter: { readonly x: BinRange; readonly y: BinRange } | null;
  readonly geo: GeoBox | null;
  /** 選んだ施設の番号。最寄りの施設がこのどれかであれば、条件を満たす */
  readonly facilities: readonly number[] | null;
};

export const NO_CLAUSES: Clauses = {
  ranges: { time: null, pop: null, change: null, aging: null },
  scatter: null,
  geo: null,
  facilities: null,
};

/** メッシュの表と、列ごとのビンの番号。表を作り直したときに1回だけ作る */
export type MeshData = {
  readonly table: MeshTable;
  readonly bins: Readonly<Record<VarKey, Int8Array>>;
  /** 時間の値を持つメッシュが1つでもあるか。リンクテーブルがなければ false */
  readonly hasTime: boolean;
};

export const meshDataOf = (table: MeshTable): MeshData => ({
  table,
  bins: {
    time: binColumn(VARS.time, table.timeMin),
    pop: binColumn(VARS.pop, table.pop),
    change: binColumn(VARS.change, table.changePct),
    aging: binColumn(VARS.aging, table.agingPct),
  },
  hasTime: table.timeMin.some((v) => !Number.isNaN(v)),
});

// 満たさなかった条件を、メッシュごとにビットで持つ。変数の条件は VAR_KEYS の順に下のビットから使う
const SCATTER_BIT = 1 << VAR_KEYS.length;
const GEO_BIT = SCATTER_BIT << 1;
const FACILITY_BIT = GEO_BIT << 1;

/** ビンごとの値。all は条件を当てない全体、pass はそのビューのほかの条件を満たす分 */
export type Layers = { readonly all: Float64Array; readonly pass: Float64Array };

export type CrossfilterOptions = {
  readonly scatterX: VarKey;
  readonly scatterY: VarKey;
  /** ヒストグラムと散布図で、メッシュの数の代わりに人口を数える */
  readonly weightByPop: boolean;
  /** 時間のしきい値（分） */
  readonly thresholdMin: number;
  readonly facilityCount: number;
};

export type CrossfilterResult = {
  /** メッシュごとの、満たさなかった条件のビット。0 なら、すべての条件を満たす */
  readonly fail: Uint16Array;
  /** 変数ごとのヒストグラム。missing は、その変数の値がないメッシュの数（条件を当てない全体で数える） */
  readonly hist: Readonly<Record<VarKey, Layers & { readonly missing: number }>>;
  /** 散布図のビン。添字は y × (横の変数のビンの数) + x */
  readonly scatter: Layers;
  /** 施設ごとの、その施設が最寄りのメッシュの人口 */
  readonly facilityPop: Layers;
  /** 施設ごとの、その施設が最寄りのメッシュの数 */
  readonly facilityMeshes: Layers;
  /** すべての条件を満たすメッシュの数と人口 */
  readonly count: number;
  readonly pop: number;
  readonly totalCount: number;
  readonly totalPop: number;
  /** すべての条件を満たすメッシュのうち、時間がしきい値以上のメッシュの人口 */
  readonly popOver: number;
  /** 全体のうち、時間がしきい値以上のメッシュの人口 */
  readonly totalPopOver: number;
};

const inRange = (bin: number, range: BinRange): boolean => bin >= range[0] && bin <= range[1];

export const crossfilter = (
  data: MeshData,
  clauses: Clauses,
  options: CrossfilterOptions,
): CrossfilterResult => {
  const { table, bins } = data;
  const n = table.length;
  const nx = VARS[options.scatterX].bins;
  const ny = VARS[options.scatterY].bins;
  const fail = new Uint16Array(n);
  const hist = VAR_KEYS.map((key) => ({
    all: new Float64Array(VARS[key].bins),
    pass: new Float64Array(VARS[key].bins),
    missing: 0,
  }));
  const scatter = { all: new Float64Array(nx * ny), pass: new Float64Array(nx * ny) };
  const facilityPop = {
    all: new Float64Array(options.facilityCount),
    pass: new Float64Array(options.facilityCount),
  };
  const facilityMeshes = {
    all: new Float64Array(options.facilityCount),
    pass: new Float64Array(options.facilityCount),
  };
  const varBins = VAR_KEYS.map((key) => bins[key]);
  const varRanges = VAR_KEYS.map((key) => clauses.ranges[key]);
  const binsX = bins[options.scatterX];
  const binsY = bins[options.scatterY];
  const selected = clauses.facilities === null ? null : new Set<number>(clauses.facilities);
  const { geo } = clauses;

  let count = 0;
  let pop = 0;
  let totalPop = 0;
  let popOver = 0;
  let totalPopOver = 0;
  for (let i = 0; i < n; i++) {
    let f = 0;
    for (let v = 0; v < VAR_KEYS.length; v++) {
      const range = varRanges[v] ?? null;
      // 値のないメッシュ（ビンが -1）は、その変数の条件を満たさない
      if (range !== null && !inRange(varBins[v]?.[i] ?? -1, range)) f |= 1 << v;
    }
    const x = binsX[i] ?? -1;
    const y = binsY[i] ?? -1;
    if (
      clauses.scatter !== null &&
      !(inRange(x, clauses.scatter.x) && inRange(y, clauses.scatter.y))
    ) {
      f |= SCATTER_BIT;
    }
    if (geo !== null) {
      const lon = table.lon[i] ?? Number.NaN;
      const lat = table.lat[i] ?? Number.NaN;
      if (!(lon >= geo.west && lon <= geo.east && lat >= geo.south && lat <= geo.north)) {
        f |= GEO_BIT;
      }
    }
    const facility = table.facilityIdx[i] ?? -1;
    if (selected !== null && !selected.has(facility)) f |= FACILITY_BIT;
    fail[i] = f;

    const p = table.pop[i] ?? 0;
    const weight = options.weightByPop ? p : 1;
    const over = (table.timeMin[i] ?? Number.NaN) >= options.thresholdMin;
    totalPop += p;
    if (over) totalPopOver += p;
    for (let v = 0; v < VAR_KEYS.length; v++) {
      const h = hist[v];
      if (h === undefined) continue;
      const bin = varBins[v]?.[i] ?? -1;
      if (bin < 0) {
        h.missing++;
        continue;
      }
      h.all[bin] = (h.all[bin] ?? 0) + weight;
      if ((f & ~(1 << v)) === 0) h.pass[bin] = (h.pass[bin] ?? 0) + weight;
    }
    if (x >= 0 && y >= 0) {
      const cell = y * nx + x;
      scatter.all[cell] = (scatter.all[cell] ?? 0) + weight;
      if ((f & ~SCATTER_BIT) === 0) scatter.pass[cell] = (scatter.pass[cell] ?? 0) + weight;
    }
    if (facility >= 0 && facility < options.facilityCount) {
      facilityPop.all[facility] = (facilityPop.all[facility] ?? 0) + p;
      facilityMeshes.all[facility] = (facilityMeshes.all[facility] ?? 0) + 1;
      if ((f & ~FACILITY_BIT) === 0) {
        facilityPop.pass[facility] = (facilityPop.pass[facility] ?? 0) + p;
        facilityMeshes.pass[facility] = (facilityMeshes.pass[facility] ?? 0) + 1;
      }
    }
    if (f === 0) {
      count++;
      pop += p;
      if (over) popOver += p;
    }
  }
  const [time, popHist, change, aging] = hist;
  if (time === undefined || popHist === undefined || change === undefined || aging === undefined) {
    throw new Error("変数の数が合わない");
  }
  return {
    fail,
    hist: { time, pop: popHist, change, aging },
    scatter,
    facilityPop,
    facilityMeshes,
    count,
    pop,
    totalCount: n,
    totalPop,
    popOver,
    totalPopOver,
  };
};
