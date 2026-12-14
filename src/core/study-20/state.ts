// 検討ページの状態の形と、更新の関数。ストア（src/app/study-20/）は、ここの関数を呼ぶだけにする。
// 持つのは、もとになる状態（設定と条件）だけである。集計の結果や色は、ここから導く。

import { type Clauses, type GeoBox, type MeshData, NO_CLAUSES } from "./crossfilter";
import { FACILITY_KIND_NOUNS, type FacilityKind, type MeshSize } from "./data";
import type { Facility } from "./mesh-table";
import {
  type BinRange,
  binRangeOf,
  formatBinRange,
  VAR_KEYS,
  VARS,
  type VarKey,
  varLabel,
} from "./vars";

export type Settings = {
  readonly year: number;
  readonly meshSize: MeshSize;
  readonly facilityKind: FacilityKind;
  /** 時間のしきい値（分）。「しきい値以上のメッシュの人口」に使う */
  readonly thresholdMin: number;
  /** ヒストグラムと散布図で、メッシュの数の代わりに人口を数える */
  readonly weightByPop: boolean;
  /** 地図を塗る変数 */
  readonly colorBy: VarKey;
  readonly scatterX: VarKey;
  readonly scatterY: VarKey;
};

export const DEFAULT_SETTINGS: Settings = {
  year: 2050,
  meshSize: "1km",
  facilityKind: "fire",
  thresholdMin: 20,
  weightByPop: true,
  colorBy: "time",
  scatterX: "time",
  scatterY: "change",
};

/** しきい値の選択肢（分） */
export const THRESHOLDS_MIN = [5, 10, 15, 20, 30, 45] as const;

export type StudyState = { readonly settings: Settings; readonly clauses: Clauses };

export const INITIAL_STATE: StudyState = { settings: DEFAULT_SETTINGS, clauses: NO_CLAUSES };

export const withRange = (clauses: Clauses, key: VarKey, range: BinRange | null): Clauses => ({
  ...clauses,
  ranges: { ...clauses.ranges, [key]: range },
});

export const withScatter = (clauses: Clauses, scatter: Clauses["scatter"]): Clauses => ({
  ...clauses,
  scatter,
});

export const withGeo = (clauses: Clauses, geo: GeoBox | null): Clauses => ({ ...clauses, geo });

/** 施設の選択を切り替える。選んだ施設がなくなれば、条件そのものをなくす */
export const toggleFacility = (clauses: Clauses, idx: number): Clauses => {
  const current = clauses.facilities ?? [];
  const next = current.includes(idx) ? current.filter((i) => i !== idx) : [...current, idx];
  return { ...clauses, facilities: next.length === 0 ? null : next };
};

/**
 * 設定を変える。条件のうち、変えたあとの設定では意味の変わるものを外す。
 * - 散布図の軸を変えたら、散布図の矩形を外す（ビンの番号が、別の変数のものになる）。
 * - 施設の種類を変えたら、施設の選択を外す（番号が、別の施設の表のものになる）。
 *   時間の範囲は残す。ビンが同じなので、同じ範囲を消防と病院で見比べられる。
 */
export const withSettings = (state: StudyState, patch: Partial<Settings>): StudyState => {
  const settings = { ...state.settings, ...patch };
  const axesChanged =
    settings.scatterX !== state.settings.scatterX || settings.scatterY !== state.settings.scatterY;
  const kindChanged = settings.facilityKind !== state.settings.facilityKind;
  return {
    settings,
    clauses: {
      ...state.clauses,
      scatter: axesChanged ? null : state.clauses.scatter,
      facilities: kindChanged ? null : state.clauses.facilities,
    },
  };
};

/** 例の条件が、時間の値を使うか。時間の値がない組（メッシュの大きさと施設の種類）では、その例を選べなくする */
export const exampleUsesTime = (example: Example): boolean =>
  example.clauses.ranges.time !== null || example.clauses.facilities !== null;

/** 例を当てたあとの施設の種類。例が種類を決めていなければ、いまの種類のままである */
export const exampleFacilityKind = (example: Example, settings: Settings): FacilityKind =>
  example.settings.facilityKind ?? settings.facilityKind;

/**
 * 状態を、読み込んだメッシュの表に合わせる。表に時間の値がないとき（リンクテーブルのない、メッシュの大きさと施設の種類の組）、
 * 時間に頼る条件を外し、地図を時間で塗る設定を人口で塗る設定に替える。変えるものがなければ、同じ state を返す。
 *
 * 条件を残すと、すべてのメッシュが条件を満たさなくなり、人口の集計まで 0 になる。
 * 塗りを残すと、すべてのメッシュが値なしの色になり、地図に何も見えなくなる。
 * ストアは、状態を書き換えるたびにこれを通す。画面のどの操作から来た状態でも、同じ扱いにするためである。
 */
export const fitToData = (state: StudyState, data: MeshData): StudyState => {
  if (data.hasTime) return state;
  const { settings, clauses } = state;
  const scatterUsesTime = settings.scatterX === "time" || settings.scatterY === "time";
  const nothingToDrop =
    settings.colorBy !== "time" &&
    clauses.ranges.time === null &&
    clauses.facilities === null &&
    (clauses.scatter === null || !scatterUsesTime);
  if (nothingToDrop) return state;
  return {
    settings: settings.colorBy === "time" ? { ...settings, colorBy: "pop" } : settings,
    clauses: {
      ...clauses,
      ranges: { ...clauses.ranges, time: null },
      scatter: scatterUsesTime ? null : clauses.scatter,
      facilities: null,
    },
  };
};

/** 条件の一覧の1行。id は解除するときに渡す */
export type ClauseItem = {
  readonly id: VarKey | "scatter" | "geo" | "facilities";
  readonly label: string;
  readonly text: string;
};

/** いまの条件を、画面に出す文にする */
export const clauseItems = (
  { settings, clauses }: StudyState,
  facilities: readonly Facility[],
): readonly ClauseItem[] => {
  const items: ClauseItem[] = [];
  for (const key of VAR_KEYS) {
    const range = clauses.ranges[key];
    if (range !== null) {
      items.push({
        id: key,
        label: varLabel(key, settings.facilityKind),
        text: formatBinRange(VARS[key], range),
      });
    }
  }
  if (clauses.scatter !== null) {
    const x = VARS[settings.scatterX];
    const y = VARS[settings.scatterY];
    const xLabel = varLabel(settings.scatterX, settings.facilityKind);
    const yLabel = varLabel(settings.scatterY, settings.facilityKind);
    items.push({
      id: "scatter",
      label: "散布図の範囲",
      text: `${xLabel} ${formatBinRange(x, clauses.scatter.x)}、${yLabel} ${formatBinRange(y, clauses.scatter.y)}`,
    });
  }
  if (clauses.geo !== null) {
    items.push({ id: "geo", label: "地図の範囲", text: "地図で選んだ矩形の中" });
  }
  if (clauses.facilities !== null) {
    const names = clauses.facilities.map((idx) => facilities[idx]?.name ?? `施設 ${idx}`);
    items.push({
      id: "facilities",
      label: `最寄りの${FACILITY_KIND_NOUNS[settings.facilityKind]}`,
      text:
        names.length <= 2
          ? names.join("、")
          : `${names.slice(0, 2).join("、")} ほか ${names.length - 2}`,
    });
  }
  return items;
};

/** 条件を1つ外す */
export const withoutClause = (clauses: Clauses, id: ClauseItem["id"]): Clauses => {
  switch (id) {
    case "scatter":
      return { ...clauses, scatter: null };
    case "geo":
      return { ...clauses, geo: null };
    case "facilities":
      return { ...clauses, facilities: null };
    default:
      return withRange(clauses, id, null);
  }
};

/** 例のボタン。押すと、設定の一部と条件をまとめて置き換える */
export type Example = {
  readonly id: string;
  readonly label: string;
  readonly settings: Partial<Settings>;
  readonly clauses: Clauses;
};

export const EXAMPLES: readonly Example[] = [
  {
    id: "far-and-shrinking",
    label: "消防から 20 分以上で、人口が半分より減る地域",
    settings: { facilityKind: "fire", year: 2050, colorBy: "change" },
    clauses: {
      ...NO_CLAUSES,
      ranges: {
        ...NO_CLAUSES.ranges,
        time: binRangeOf(VARS.time, 20, null),
        change: binRangeOf(VARS.change, null, -50),
      },
    },
  },
  {
    id: "near-and-aged",
    label: "消防から 10 分未満で、高齢化率が 50% 以上の地域",
    settings: { facilityKind: "fire", year: 2050, colorBy: "aging" },
    clauses: {
      ...NO_CLAUSES,
      ranges: {
        ...NO_CLAUSES.ranges,
        time: binRangeOf(VARS.time, null, 10),
        aging: binRangeOf(VARS.aging, 50, null),
      },
    },
  },
  {
    id: "far-from-hospital",
    label: "病院まで 30 分以上で、高齢化率が 40% 以上の地域",
    settings: { facilityKind: "medical", year: 2050, colorBy: "time" },
    clauses: {
      ...NO_CLAUSES,
      ranges: {
        ...NO_CLAUSES.ranges,
        time: binRangeOf(VARS.time, 30, null),
        aging: binRangeOf(VARS.aging, 40, null),
      },
    },
  },
  {
    id: "dense",
    label: "人口が 1,000 人以上のメッシュ",
    settings: { colorBy: "time" },
    clauses: {
      ...NO_CLAUSES,
      ranges: { ...NO_CLAUSES.ranges, pop: binRangeOf(VARS.pop, 1000, null) },
    },
  },
];

/** 例を当てる。当てたあとの設定で意味の変わる条件は、例の側に書かない前提である */
export const withExample = (state: StudyState, example: Example): StudyState => ({
  settings: { ...state.settings, ...example.settings },
  clauses: example.clauses,
});
