// グラフと地図に出す変数の定義と、値からビンへの変換。
// ビンは変数ごとに固定する。年や条件を変えても軸が動かないので、分布の変化を見比べられる。

import type { Classification } from "../classify/classify";
import { hex } from "../classify/color";
import { classificationOf } from "../classify/scales";
import { CONDITION_SHORT_LABELS, type ConditionChoice, TIME_MODES, type TimeMode } from "./data";
import type { MeshTable } from "./mesh-table";

/** 変数。はじめの3つは時間で、名前は画面で見る時間（data.ts の TimeMode）と同じである */
export const VAR_KEYS = [...TIME_MODES, "pop", "change", "aging", "demand"] as const;
export type VarKey = (typeof VAR_KEYS)[number];

export const isTimeVar = (key: VarKey): key is TimeMode => TIME_MODES.some((mode) => mode === key);

export type VarDef = {
  readonly key: VarKey;
  readonly label: string;
  /** 選択肢や軸の名前に使う、短い名前 */
  readonly shortLabel: string;
  readonly unit: string;
  /** 軸の下端と上端。log が true のときは、値の常用対数で持つ */
  readonly lo: number;
  readonly hi: number;
  /** ビンの数。127 以下（ビンの番号を Int8Array で持つ） */
  readonly bins: number;
  readonly log: boolean;
  /** 軸に書く目盛り（値そのもの） */
  readonly ticks: readonly number[];
  /**
   * 軸の外の値がありうるか。ある側では、端のビン1つを、外の値のためのビンにする。
   * lo と hi は、そのビンの分だけ外に取る（時間は 60 分までの 30 ビンに、60 分以上の 1 ビンを足して、hi を 62 にする）。
   * 外の値を捨てると、集計値とグラフの合計が合わなくなる。ふつうのビンに混ぜると、目盛りと中身がずれる。
   */
  readonly overflow: { readonly lo: boolean; readonly hi: boolean };
  /** 地図の塗りの階級と配色。区切りは、この変数の値の単位（分、人、%）で持つ */
  readonly classification: Classification;
};

/** 既存の画面の階級（比で持つ）を、% の単位に直す */
const inPercent = ({ breaks, colors }: Classification): Classification => ({
  breaks: breaks.map((b) => b * 100),
  colors,
});

/**
 * 到達時間の配色。DADS の Cyan の 100、300、500、700、1000、1200 を、短い順に使う。
 * 既存の指標の色相（Purple、Orange、Red、Blue、Green）と重ならない色を選んだ。
 */
const TIME_CLASSIFICATION: Classification = {
  breaks: [5, 10, 15, 20, 30],
  colors: ["#c8f8ff", "#79e2f2", "#01b7d6", "#008da6", "#006173", "#003741"].map(hex),
};

/**
 * 総所要時間の階級。配色は到達時間と同じにする。
 * 現場での活動の 20 分を含むので、区切りを 30 分から取る（30 分は、走る時間の合計が 10 分にあたる）。
 */
const TOTAL_CLASSIFICATION: Classification = {
  breaks: [30, 35, 40, 50, 60],
  colors: TIME_CLASSIFICATION.colors,
};

/**
 * 推計搬送人員の階級。1km メッシュの分布（2025 年の中央値が約 7 人、95% 点が約 113 人、最大が約 420 人）から決めた。
 * 配色は、DADS の Magenta の 100、300、500、700、1000、1200 を、少ない順に使う。
 */
const DEMAND_CLASSIFICATION: Classification = {
  breaks: [1, 5, 20, 50, 100],
  colors: ["#ffd0ff", "#ff8eff", "#f137f1", "#c000c0", "#6c006c", "#3b003b"].map(hex),
};

/**
 * 最寄りの施設との間の時間の変数。消防と病院で、軸とビンを同じにする。
 * 名前は、時間の向きが分かるように書き分ける（消防は施設からメッシュへ、病院はメッシュから施設へ走る）。
 */
const travelVar = (key: "fire" | "medical", label: string, shortLabel: string): VarDef => ({
  key,
  label,
  shortLabel,
  unit: "分",
  lo: 0,
  hi: 62,
  bins: 31,
  log: false,
  ticks: [0, 10, 20, 30, 40, 50, 60],
  overflow: { lo: false, hi: true },
  classification: TIME_CLASSIFICATION,
});

export const VARS: Readonly<Record<VarKey, VarDef>> = {
  total: {
    key: "total",
    label: "総所要時間",
    shortLabel: "総所要時間",
    unit: "分",
    // 現場での活動の 20 分を含むので、軸は 20 分から始める。90 分までの 35 ビンに、90 分以上の 1 ビンを足す
    lo: 20,
    hi: 92,
    bins: 36,
    log: false,
    ticks: [20, 30, 40, 50, 60, 70, 80, 90],
    overflow: { lo: false, hi: true },
    classification: TOTAL_CLASSIFICATION,
  },
  fire: travelVar("fire", "最寄りの消防の施設からの時間", "消防からの時間"),
  medical: travelVar("medical", "最寄りの病院までの時間", "病院までの時間"),
  pop: {
    key: "pop",
    label: "人口",
    shortLabel: "人口",
    unit: "人",
    // 1 桁を 6 ビンに分ける。左端は 1 人未満（0 人を含む）、右端は 1 万人以上のビン
    lo: -1 / 6,
    hi: 4 + 1 / 6,
    bins: 26,
    log: true,
    ticks: [1, 10, 100, 1000, 10000],
    overflow: { lo: true, hi: true },
    classification: classificationOf("pop", "mesh"),
  },
  change: {
    key: "change",
    label: "人口の変化率（2025 年比）",
    shortLabel: "人口の変化率",
    unit: "%",
    lo: -100,
    hi: 25,
    bins: 25,
    log: false,
    ticks: [-100, -75, -50, -25, 0, 20],
    overflow: { lo: false, hi: true },
    classification: inPercent(classificationOf("pop_change", "mesh")),
  },
  aging: {
    key: "aging",
    label: "高齢化率",
    shortLabel: "高齢化率",
    unit: "%",
    lo: 0,
    hi: 100,
    bins: 20,
    log: false,
    ticks: [0, 20, 40, 60, 80, 100],
    overflow: { lo: false, hi: false },
    classification: inPercent(classificationOf("aging_rate", "mesh")),
  },
  demand: {
    key: "demand",
    label: "推計搬送人員",
    shortLabel: "推計搬送人員",
    unit: "人/年",
    // 1 桁を 6 ビンに分ける。左端は 0.1 人未満（0 人を含む）、右端は 1,000 人以上のビン
    lo: -1 - 1 / 6,
    hi: 3 + 1 / 6,
    bins: 26,
    log: true,
    // 幅の狭い段に置くので、1,000 の目盛りは 100 と重なる。目盛りは 100 までにする
    ticks: [0.1, 1, 10, 100],
    overflow: { lo: true, hi: true },
    classification: DEMAND_CLASSIFICATION,
  },
};

/** 変数の名前に、選んだ傷病を添える。傷病が効くのは、病院までの時間を含む変数だけである */
export const varLabel = (key: VarKey, condition: ConditionChoice): string =>
  condition !== "any" && (key === "total" || key === "medical")
    ? `${VARS[key].label}（${CONDITION_SHORT_LABELS[condition]}）`
    : VARS[key].label;

/** メッシュの表から、変数の列を取り出す */
export const columnOf = (table: MeshTable, key: VarKey): Float32Array => {
  switch (key) {
    case "total":
      return table.totalMin;
    case "fire":
      return table.nearest.fire.timeMin;
    case "medical":
      return table.nearest.medical.timeMin;
    case "pop":
      return table.pop;
    case "change":
      return table.changePct;
    case "aging":
      return table.agingPct;
    case "demand":
      return table.demand;
  }
};

/**
 * 値の、軸の上の位置。単位はビンで、0 が左端、def.bins が右端。軸の外の値は端に寄せる。値なしは NaN。
 * 対数の軸で 0 以下の値は、左端に寄せる。
 */
export const valuePosition = (def: VarDef, value: number): number => {
  if (Number.isNaN(value)) return Number.NaN;
  const t = def.log ? (value > 0 ? Math.log10(value) : Number.NEGATIVE_INFINITY) : value;
  const position = ((t - def.lo) / (def.hi - def.lo)) * def.bins;
  return Math.max(0, Math.min(def.bins, position));
};

/** 境界ちょうどの値が、浮動小数点の誤差で下のビンに落ちないようにするための余裕 */
const EDGE_EPSILON = 1e-9;

/** 値のビンの番号（0 から def.bins - 1）。値なしは -1。上端ちょうどの値は、最後のビンに入れる */
export const toBin = (def: VarDef, value: number): number => {
  const position = valuePosition(def, value);
  return Number.isNaN(position) ? -1 : Math.min(def.bins - 1, Math.floor(position + EDGE_EPSILON));
};

/** ビンの境界の値。edge は 0 から def.bins までで、edge 番めのビンの下端にあたる */
export const binEdge = (def: VarDef, edge: number): number => {
  const t = def.lo + ((def.hi - def.lo) * edge) / def.bins;
  return def.log ? 10 ** t : t;
};

/** 列の値を、ビンの番号の配列にする */
export const binColumn = (def: VarDef, values: ArrayLike<number>): Int8Array => {
  const out = new Int8Array(values.length);
  for (let i = 0; i < values.length; i++) {
    out[i] = toBin(def, values[i] ?? Number.NaN);
  }
  return out;
};

/** ビンの番号の範囲。両端を含む */
export type BinRange = readonly [number, number];

/**
 * 値の範囲（lo 以上 hi 未満）を、ビンの番号の範囲にする。null は、その側に限りがないことを表す。
 * 境界は、いちばん近いビンの境界に合わせる。例の条件を、値で書くために使う。
 */
export const binRangeOf = (def: VarDef, lo: number | null, hi: number | null): BinRange => {
  const first = lo === null ? 0 : Math.round(valuePosition(def, lo));
  const end = hi === null ? def.bins : Math.round(valuePosition(def, hi));
  const from = Math.max(0, Math.min(def.bins - 1, first));
  return [from, Math.max(from, Math.min(def.bins - 1, end - 1))];
};

const PEOPLE = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });

/** 人数。1 万以上は「12.3万」の形にする */
export const formatPeople = (value: number): string =>
  value >= 10000 ? `${(value / 10000).toFixed(1)}万` : PEOPLE.format(Math.round(value));

/** 割合（0〜1）を「12.3%」の形にする。分母が 0 のときの NaN は「—」 */
export const formatShare = (ratio: number): string =>
  Number.isFinite(ratio) ? `${(ratio * 100).toFixed(1)}%` : "—";

/** 変数の値を、単位を付けずに書く。値なしは「—」 */
export const formatValue = (def: VarDef, value: number): string => {
  if (Number.isNaN(value)) return "—";
  if (def.key === "pop" || def.key === "demand") {
    if (value >= 10000) return `${(value / 10000).toFixed(1).replace(/\.0$/, "")}万`;
    // 10 人未満は、ビンの境界（1.5、2.2 など）を見分けられるよう、小数 1 桁まで書く
    return value < 10 ? String(Number(value.toFixed(1))) : PEOPLE.format(Math.round(value));
  }
  const rounded = Math.round(value);
  return def.key === "change" && rounded > 0 ? `+${rounded}` : String(rounded);
};

/**
 * ビンの範囲を、値の範囲の文にする。例：「20〜54 分」「60 分以上」「1 人未満」。
 * 端のビンが軸の外の値を含むときは、その側を「以上」「未満」で書く。
 */
export const formatBinRange = (def: VarDef, [from, to]: BinRange): string => {
  const lower = formatValue(def, binEdge(def, from));
  const upper = formatValue(def, binEdge(def, to + 1));
  const openLo = from === 0 && def.overflow.lo;
  const openHi = to === def.bins - 1 && def.overflow.hi;
  if (openLo && openHi) return "すべて";
  if (openHi) return `${lower} ${def.unit}以上`;
  if (openLo) return `${upper} ${def.unit}未満`;
  return `${lower}〜${upper} ${def.unit}`;
};

/** 軸の目盛り。at はビンの単位での位置、label は書く文字 */
export type AxisTick = { readonly at: number; readonly label: string };

/** 軸の目盛り。軸の外の値のためのビンの左端の目盛りには、「+」を付ける（「60+」） */
export const axisTicks = (def: VarDef): readonly AxisTick[] =>
  def.ticks.map((value) => {
    const at = Math.round(valuePosition(def, value) * 1e6) / 1e6;
    const label = formatValue(def, value);
    return { at, label: at === def.bins - 1 && def.overflow.hi ? `${label}+` : label };
  });

/** 変数ごとの軸の目盛り。描くたびに作り直さないよう、1回だけ作る */
export const AXIS_TICKS: Readonly<Record<VarKey, readonly AxisTick[]>> = {
  total: axisTicks(VARS.total),
  fire: axisTicks(VARS.fire),
  medical: axisTicks(VARS.medical),
  pop: axisTicks(VARS.pop),
  change: axisTicks(VARS.change),
  aging: axisTicks(VARS.aging),
  demand: axisTicks(VARS.demand),
};

export const isVarKey = (value: string): value is VarKey => VAR_KEYS.some((key) => key === value);
