// 検討ページの状態の形と、更新の関数。ストア（src/app/study-20/）は、ここの関数を呼ぶだけにする。
// 持つのは、もとになる状態（設定と条件）だけである。集計の結果や色は、ここから導く。

import { type Clauses, type GeoBox, type MeshData, NO_CLAUSES, type Weight } from "./crossfilter";
import {
  type ConditionChoice,
  FACILITY_KIND_NOUNS,
  FACILITY_KINDS,
  type FacilityKind,
  hasTimeData,
  kindsOf,
  type MeshSize,
  type Study20Manifest,
  TIME_MODES,
  type TimeMode,
} from "./data";
import type { FacilitiesByKind, FacilityRef } from "./mesh-table";
import {
  type BinRange,
  binRangeOf,
  formatBinRange,
  isTimeVar,
  VAR_KEYS,
  VARS,
  type VarKey,
  varLabel,
} from "./vars";

export type Settings = {
  readonly year: number;
  readonly meshSize: MeshSize;
  /**
   * 見る時間。時間のヒストグラム、しきい値以上の人口、地図を時間で塗るときの変数が、この時間になる。
   * 地図には、この時間に関わる種類の施設（総所要時間なら、消防と病院の両方）の印を出す。
   */
  readonly timeMode: TimeMode;
  /**
   * 傷病。病院までの時間と総所要時間が、その傷病に対応する病院だけを候補にしたものになる。
   * 地図の病院の印と、病院ごとの棒も、対応する病院だけにする。
   */
  readonly condition: ConditionChoice;
  /** 時間のしきい値（分）。「しきい値以上のメッシュの人口」に使う */
  readonly thresholdMin: number;
  /** ヒストグラムと散布図で数えるもの */
  readonly weight: Weight;
  /** 地図を塗る変数。時間の変数は、見る時間と同じものだけを選べる */
  readonly colorBy: VarKey;
  readonly scatterX: VarKey;
  readonly scatterY: VarKey;
  /** 総所要時間を見ている間に、施設ごとの棒に出す施設の種類 */
  readonly rankKind: FacilityKind;
  /** 二次医療圏の境界と名前を、地図に出すか */
  readonly showMedicalAreas: boolean;
};

/** 見る時間ごとの、しきい値の選択肢（分）と、はじめの値 */
export const THRESHOLDS: Readonly<
  Record<TimeMode, { readonly options: readonly number[]; readonly initial: number }>
> = {
  // 総所要時間は、現場での活動の 20 分を含む。40 分は、長野県の病院収容所要時間の平均（40.5 分）に近い
  total: { options: [30, 35, 40, 50, 60, 90], initial: 40 },
  fire: { options: [5, 10, 15, 20, 30, 45], initial: 20 },
  medical: { options: [5, 10, 15, 20, 30, 45], initial: 20 },
};

export const DEFAULT_SETTINGS: Settings = {
  year: 2050,
  meshSize: "1km",
  timeMode: "total",
  condition: "any",
  thresholdMin: THRESHOLDS.total.initial,
  weight: "pop",
  colorBy: "total",
  scatterX: "fire",
  scatterY: "medical",
  rankKind: "fire",
  showMedicalAreas: true,
};

export type StudyState = { readonly settings: Settings; readonly clauses: Clauses };

export const INITIAL_STATE: StudyState = { settings: DEFAULT_SETTINGS, clauses: NO_CLAUSES };

/** 施設ごとの棒に出す施設の種類。総所要時間を見ている間は選んだ種類、ほかは、見ている時間の施設である */
export const rankKindOf = (settings: Settings): FacilityKind =>
  settings.timeMode === "total" ? settings.rankKind : settings.timeMode;

/** 地図を塗る変数の選択肢。時間は、見ている時間だけにする */
export const colorVarsOf = (settings: Settings): readonly VarKey[] =>
  VAR_KEYS.filter((key) => !isTimeVar(key) || key === settings.timeMode);

export const withRange = (clauses: Clauses, key: VarKey, range: BinRange | null): Clauses => ({
  ...clauses,
  ranges: { ...clauses.ranges, [key]: range },
});

export const withScatter = (clauses: Clauses, scatter: Clauses["scatter"]): Clauses => ({
  ...clauses,
  scatter,
});

export const withGeo = (clauses: Clauses, geo: GeoBox | null): Clauses => ({ ...clauses, geo });

/** 施設の選択を切り替える。その種類の選んだ施設がなくなれば、その種類の条件をなくす */
export const toggleFacility = (clauses: Clauses, { kind, idx }: FacilityRef): Clauses => {
  const current = clauses.facilities[kind] ?? [];
  const next = current.includes(idx) ? current.filter((i) => i !== idx) : [...current, idx];
  return {
    ...clauses,
    facilities: { ...clauses.facilities, [kind]: next.length === 0 ? null : next },
  };
};

/** keys の変数の範囲を外す。外すものがなければ、同じ ranges を返す */
const withoutRanges = (ranges: Clauses["ranges"], keys: readonly VarKey[]): Clauses["ranges"] =>
  keys.every((key) => ranges[key] === null)
    ? ranges
    : { ...ranges, ...Object.fromEntries(keys.map((key) => [key, null])) };

/** kinds の種類の施設の選択を外す。外すものがなければ、同じ facilities を返す */
const withoutFacilities = (
  facilities: Clauses["facilities"],
  kinds: readonly FacilityKind[],
): Clauses["facilities"] =>
  kinds.every((kind) => facilities[kind] === null)
    ? facilities
    : { ...facilities, ...Object.fromEntries(kinds.map((kind) => [kind, null])) };

/** 病院までの時間を含む変数。傷病を変えると、値が変わる */
const usesMedical = (key: VarKey): boolean => key === "total" || key === "medical";

/** 病院までの時間に頼る条件を外す */
const withoutMedical = (clauses: Clauses, { scatterX, scatterY }: Settings): Clauses => ({
  ...clauses,
  ranges: withoutRanges(clauses.ranges, VAR_KEYS.filter(usesMedical)),
  scatter: usesMedical(scatterX) || usesMedical(scatterY) ? null : clauses.scatter,
  facilities: withoutFacilities(clauses.facilities, ["medical"]),
});

/**
 * 設定を変える。条件のうち、変えたあとの設定では画面に出ない表示のものを外す。
 * - 散布図の軸を変えたら、散布図の矩形を外す（ビンの番号が、別の変数のものになる）。
 * - 見る時間を変えたら、ほかの時間の範囲を外す（ヒストグラムに出るのは、見ている時間だけである）。
 *   地図に印の出ない種類の施設の選択も外す。
 *   地図を時間で塗っていれば、新しい時間で塗る。しきい値が新しい時間の選択肢になければ、はじめの値にする。
 * - 傷病を変えたら、病院までの時間に頼る条件（病院までの時間と総所要時間の範囲、病院の選択、
 *   そのどちらかの時間を軸に持つ散布図の矩形）を外す。同じ範囲でも、別の病院までの時間を指すことになるからである。
 */
export const withSettings = (state: StudyState, patch: Partial<Settings>): StudyState => {
  const merged = { ...state.settings, ...patch };
  const axesChanged =
    merged.scatterX !== state.settings.scatterX || merged.scatterY !== state.settings.scatterY;
  const clauses =
    merged.condition === state.settings.condition
      ? state.clauses
      : withoutMedical(state.clauses, state.settings);
  const scatter = axesChanged ? null : clauses.scatter;
  if (merged.timeMode === state.settings.timeMode) {
    return { settings: merged, clauses: { ...clauses, scatter } };
  }
  const mode = merged.timeMode;
  const thresholds = THRESHOLDS[mode];
  const visible = kindsOf(mode);
  return {
    settings: {
      ...merged,
      // 地図を時間で塗っていれば、新しい時間で塗る
      colorBy: isTimeVar(merged.colorBy) ? mode : merged.colorBy,
      thresholdMin: thresholds.options.includes(merged.thresholdMin)
        ? merged.thresholdMin
        : thresholds.initial,
    },
    clauses: {
      ...clauses,
      scatter,
      ranges: withoutRanges(
        clauses.ranges,
        TIME_MODES.filter((key) => key !== mode),
      ),
      facilities: withoutFacilities(
        clauses.facilities,
        FACILITY_KINDS.filter((kind) => !visible.includes(kind)),
      ),
    },
  };
};

/**
 * 例の条件が使う時間。そのデータがない組（メッシュの大きさと時間）では、その例を選べなくする。
 * 施設の選択は、その種類の施設との間の時間を使うものとして数える。
 */
export const exampleTimes = (example: Example): readonly TimeMode[] =>
  TIME_MODES.filter(
    (mode) =>
      example.clauses.ranges[mode] !== null ||
      (mode !== "total" && example.clauses.facilities[mode] !== null),
  );

/** 例を、いまのメッシュの大きさで選べるか */
export const exampleAvailable = (
  example: Example,
  manifest: Study20Manifest,
  meshSize: MeshSize,
): boolean => exampleTimes(example).every((mode) => hasTimeData(manifest, meshSize, mode));

/**
 * 状態を、読み込んだメッシュの表に合わせる。値のない時間（リンクテーブルのない、メッシュの大きさと施設の種類の組）に頼る条件を外し、
 * 地図をその時間で塗る設定を、人口で塗る設定に替える。変えるものがなければ、同じ state を返す。
 *
 * 条件を残すと、すべてのメッシュが条件を満たさなくなり、人口の集計まで 0 になる。
 * 塗りを残すと、すべてのメッシュが値なしの色になり、地図に何も見えなくなる。
 * ストアは、状態を書き換えるたびにこれを通す。画面のどの操作から来た状態でも、同じ扱いにするためである。
 */
export const fitToData = (state: StudyState, data: MeshData): StudyState => {
  const missing = TIME_MODES.filter((mode) => !data.hasTime[mode]);
  if (missing.length === 0) return state;
  const { settings, clauses } = state;
  const lacks = (key: VarKey): boolean => isTimeVar(key) && missing.includes(key);
  const colorBy = lacks(settings.colorBy) ? "pop" : settings.colorBy;
  const ranges = withoutRanges(clauses.ranges, missing);
  const scatter = lacks(settings.scatterX) || lacks(settings.scatterY) ? null : clauses.scatter;
  const facilities = withoutFacilities(
    clauses.facilities,
    FACILITY_KINDS.filter((kind) => !data.hasTime[kind]),
  );
  if (
    colorBy === settings.colorBy &&
    ranges === clauses.ranges &&
    scatter === clauses.scatter &&
    facilities === clauses.facilities
  ) {
    return state;
  }
  return {
    settings: colorBy === settings.colorBy ? settings : { ...settings, colorBy },
    clauses: { ...clauses, ranges, scatter, facilities },
  };
};

/** 条件の一覧の1行。id は解除するときに渡す */
export type ClauseItem = {
  readonly id: VarKey | "scatter" | "geo" | `facilities:${FacilityKind}`;
  readonly label: string;
  readonly text: string;
};

/** いまの条件を、画面に出す文にする */
export const clauseItems = (
  { settings, clauses }: StudyState,
  facilities: FacilitiesByKind,
): readonly ClauseItem[] => {
  const items: ClauseItem[] = [];
  for (const key of VAR_KEYS) {
    const range = clauses.ranges[key];
    if (range !== null) {
      items.push({
        id: key,
        label: varLabel(key, settings.condition),
        text: formatBinRange(VARS[key], range),
      });
    }
  }
  if (clauses.scatter !== null) {
    const x = VARS[settings.scatterX];
    const y = VARS[settings.scatterY];
    items.push({
      id: "scatter",
      label: "組み合わせの範囲",
      text: `${x.label} ${formatBinRange(x, clauses.scatter.x)}、${y.label} ${formatBinRange(y, clauses.scatter.y)}`,
    });
  }
  if (clauses.geo !== null) {
    items.push({ id: "geo", label: "地図の範囲", text: "地図で選んだ矩形の中" });
  }
  for (const kind of FACILITY_KINDS) {
    const chosen = clauses.facilities[kind];
    if (chosen === null) continue;
    const names = chosen.map((idx) => facilities[kind][idx]?.name ?? `施設 ${idx}`);
    items.push({
      id: `facilities:${kind}`,
      label: `最寄りの${FACILITY_KIND_NOUNS[kind]}`,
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
    case "facilities:fire":
      return { ...clauses, facilities: withoutFacilities(clauses.facilities, ["fire"]) };
    case "facilities:medical":
      return { ...clauses, facilities: withoutFacilities(clauses.facilities, ["medical"]) };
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
    id: "long-total-and-aged",
    label: "総所要時間が 60 分以上で、高齢化率が 40% 以上の地域",
    settings: { timeMode: "total", year: 2050, colorBy: "total" },
    clauses: {
      ...NO_CLAUSES,
      ranges: {
        ...NO_CLAUSES.ranges,
        total: binRangeOf(VARS.total, 60, null),
        aging: binRangeOf(VARS.aging, 40, null),
      },
    },
  },
  {
    id: "far-and-shrinking",
    label: "消防から 20 分以上で、人口が半分より減る地域",
    settings: { timeMode: "fire", year: 2050, colorBy: "change" },
    clauses: {
      ...NO_CLAUSES,
      ranges: {
        ...NO_CLAUSES.ranges,
        fire: binRangeOf(VARS.fire, 20, null),
        change: binRangeOf(VARS.change, null, -50),
      },
    },
  },
  {
    id: "far-from-hospital",
    label: "病院まで 30 分以上で、高齢化率が 40% 以上の地域",
    settings: { timeMode: "medical", year: 2050, colorBy: "medical" },
    clauses: {
      ...NO_CLAUSES,
      ranges: {
        ...NO_CLAUSES.ranges,
        medical: binRangeOf(VARS.medical, 30, null),
        aging: binRangeOf(VARS.aging, 40, null),
      },
    },
  },
  {
    id: "dense",
    label: "人口が 1,000 人以上のメッシュ",
    settings: { timeMode: "total", colorBy: "total" },
    clauses: {
      ...NO_CLAUSES,
      ranges: { ...NO_CLAUSES.ranges, pop: binRangeOf(VARS.pop, 1000, null) },
    },
  },
];

/**
 * 例を当てる。設定は withSettings を通して、しきい値を見る時間に合わせる。
 * 条件は、例のものにそっくり置き換える（当てたあとの設定で画面に出ない条件は、例の側に書かない前提である）。
 */
export const withExample = (state: StudyState, example: Example): StudyState => ({
  settings: withSettings(state, example.settings).settings,
  clauses: example.clauses,
});
