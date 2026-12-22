// クロスフィルター。条件はビューごとに1つで、AND でつなぐ。
// 各ビューの集計には、そのビュー自身の条件を当てない（範囲を動かしても、自分の棒の形は変わらない）。
// メッシュの表を1回なめて、メッシュごとの合否、グラフごとの値、集計値をまとめて求める。

import { FACILITY_KINDS, type FacilityKind, type TimeMode } from "./data";
import type { MeshTable } from "./mesh-table";
import { type BinRange, binColumn, columnOf, VAR_KEYS, VARS, type VarKey } from "./vars";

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
  /**
   * 種類ごとの、選んだ施設の番号。その種類の最寄りの施設がこのどれかであれば、条件を満たす。
   * 消防と病院の両方を選ぶと、「この消防の施設が最寄りで、かつ、この病院が最寄り」のメッシュになる。
   */
  readonly facilities: Readonly<Record<FacilityKind, readonly number[] | null>>;
};

export const NO_CLAUSES: Clauses = {
  ranges: {
    total: null,
    fire: null,
    medical: null,
    pop: null,
    change: null,
    aging: null,
    demand: null,
  },
  scatter: null,
  geo: null,
  facilities: { fire: null, medical: null },
};

/** メッシュの表と、列ごとのビンの番号。表を作り直したときに1回だけ作る */
export type MeshData = {
  readonly table: MeshTable;
  readonly bins: Readonly<Record<VarKey, Int8Array>>;
  /** 時間ごとの、値を持つメッシュが1つでもあるか。リンクテーブルがなければ false。総所要時間には、消防と病院の両方が要る */
  readonly hasTime: Readonly<Record<TimeMode, boolean>>;
};

const binsOf = (table: MeshTable, key: VarKey): Int8Array =>
  binColumn(VARS[key], columnOf(table, key));

const hasValue = (table: MeshTable, key: VarKey): boolean =>
  columnOf(table, key).some((v) => !Number.isNaN(v));

export const meshDataOf = (table: MeshTable): MeshData => ({
  table,
  bins: {
    total: binsOf(table, "total"),
    fire: binsOf(table, "fire"),
    medical: binsOf(table, "medical"),
    pop: binsOf(table, "pop"),
    change: binsOf(table, "change"),
    aging: binsOf(table, "aging"),
    demand: binsOf(table, "demand"),
  },
  hasTime: {
    total: hasValue(table, "total"),
    fire: hasValue(table, "fire"),
    medical: hasValue(table, "medical"),
  },
});

// 満たさなかった条件を、メッシュごとにビットで持つ。変数の条件は VAR_KEYS の順に下のビットから使う
const SCATTER_BIT = 1 << VAR_KEYS.length;
const GEO_BIT = SCATTER_BIT << 1;
const FACILITY_BITS: Readonly<Record<FacilityKind, number>> = {
  fire: GEO_BIT << 1,
  medical: GEO_BIT << 2,
};

/** ビンごとの値。all は条件を当てない全体、pass はそのビューのほかの条件を満たす分 */
export type Layers = { readonly all: Float64Array; readonly pass: Float64Array };

/** グラフで数えるもの。pop は人口、demand は推計搬送人員、mesh はメッシュの数 */
export const WEIGHTS = ["pop", "demand", "mesh"] as const;
export type Weight = (typeof WEIGHTS)[number];

export const isWeight = (value: unknown): value is Weight =>
  WEIGHTS.some((weight) => weight === value);

export type CrossfilterOptions = {
  readonly scatterX: VarKey;
  readonly scatterY: VarKey;
  /** ヒストグラムと散布図で数えるもの */
  readonly weight: Weight;
  /** しきい値と比べる時間 */
  readonly thresholdVar: TimeMode;
  /** 時間のしきい値（分） */
  readonly thresholdMin: number;
  /** 種類ごとの施設の数 */
  readonly facilityCounts: Readonly<Record<FacilityKind, number>>;
};

/** 施設ごとの集計。添字は施設の番号 */
export type FacilityTotals = {
  /** その施設が最寄りのメッシュの人口 */
  readonly pop: Layers;
  /** その施設が最寄りのメッシュの数 */
  readonly meshes: Layers;
};

export type CrossfilterResult = {
  /** メッシュごとの、満たさなかった条件のビット。0 なら、すべての条件を満たす */
  readonly fail: Uint16Array;
  /** 変数ごとのヒストグラム。missing は、その変数の値がないメッシュの数（条件を当てない全体で数える） */
  readonly hist: Readonly<Record<VarKey, Layers & { readonly missing: number }>>;
  /** 散布図のビン。添字は y × (横の変数のビンの数) + x */
  readonly scatter: Layers;
  /** 種類ごとの、施設ごとの集計。pass は、その種類の施設の選択のほかの条件を満たす分 */
  readonly facilities: Readonly<Record<FacilityKind, FacilityTotals>>;
  /** すべての条件を満たすメッシュの数と人口 */
  readonly count: number;
  readonly pop: number;
  readonly totalCount: number;
  readonly totalPop: number;
  /** すべての条件を満たすメッシュのうち、時間がしきい値以上のメッシュの人口 */
  readonly popOver: number;
  /** 全体のうち、時間がしきい値以上のメッシュの人口 */
  readonly totalPopOver: number;
  /** すべての条件を満たすメッシュの推計搬送人員（人/年）。値のないメッシュ（秘匿の印のあるもの）は 0 として足す */
  readonly demand: number;
  readonly totalDemand: number;
  /** すべての条件を満たすメッシュのうち、時間がしきい値以上のメッシュの推計搬送人員 */
  readonly demandOver: number;
};

const inRange = (bin: number, range: BinRange): boolean => bin >= range[0] && bin <= range[1];

const layersOf = (length: number): Layers => ({
  all: new Float64Array(length),
  pass: new Float64Array(length),
});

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
  const scatter = layersOf(nx * ny);
  const byKind = FACILITY_KINDS.map((kind) => {
    const chosen = clauses.facilities[kind];
    const count = options.facilityCounts[kind];
    return {
      bit: FACILITY_BITS[kind],
      nearest: table.nearest[kind].idx,
      selected: chosen === null ? null : new Set<number>(chosen),
      count,
      pop: layersOf(count),
      meshes: layersOf(count),
    };
  });
  const thresholdColumn = columnOf(table, options.thresholdVar);
  const varBins = VAR_KEYS.map((key) => bins[key]);
  const varRanges = VAR_KEYS.map((key) => clauses.ranges[key]);
  const binsX = bins[options.scatterX];
  const binsY = bins[options.scatterY];
  const { geo } = clauses;

  let count = 0;
  let pop = 0;
  let totalPop = 0;
  let popOver = 0;
  let totalPopOver = 0;
  let demand = 0;
  let totalDemand = 0;
  let demandOver = 0;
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
    for (const k of byKind) {
      if (k.selected !== null && !k.selected.has(k.nearest[i] ?? -1)) f |= k.bit;
    }
    fail[i] = f;

    const p = table.pop[i] ?? 0;
    const rawDemand = table.demand[i] ?? Number.NaN;
    const d = Number.isNaN(rawDemand) ? 0 : rawDemand;
    const weight = options.weight === "pop" ? p : options.weight === "demand" ? d : 1;
    const over = (thresholdColumn[i] ?? Number.NaN) >= options.thresholdMin;
    totalPop += p;
    totalDemand += d;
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
    for (const k of byKind) {
      const facility = k.nearest[i] ?? -1;
      if (facility < 0 || facility >= k.count) continue;
      k.pop.all[facility] = (k.pop.all[facility] ?? 0) + p;
      k.meshes.all[facility] = (k.meshes.all[facility] ?? 0) + 1;
      if ((f & ~k.bit) === 0) {
        k.pop.pass[facility] = (k.pop.pass[facility] ?? 0) + p;
        k.meshes.pass[facility] = (k.meshes.pass[facility] ?? 0) + 1;
      }
    }
    if (f === 0) {
      count++;
      pop += p;
      demand += d;
      if (over) {
        popOver += p;
        demandOver += d;
      }
    }
  }
  const [total, fire, medical, popHist, change, aging, demandHist] = hist;
  const [fireTotals, medicalTotals] = byKind;
  if (
    total === undefined ||
    fire === undefined ||
    medical === undefined ||
    popHist === undefined ||
    change === undefined ||
    aging === undefined ||
    demandHist === undefined ||
    fireTotals === undefined ||
    medicalTotals === undefined
  ) {
    throw new Error("変数か施設の種類の数が合わない");
  }
  return {
    fail,
    hist: { total, fire, medical, pop: popHist, change, aging, demand: demandHist },
    scatter,
    facilities: {
      fire: { pop: fireTotals.pop, meshes: fireTotals.meshes },
      medical: { pop: medicalTotals.pop, meshes: medicalTotals.meshes },
    },
    count,
    pop,
    totalCount: n,
    totalPop,
    popOver,
    totalPopOver,
    demand,
    totalDemand,
    demandOver,
  };
};
