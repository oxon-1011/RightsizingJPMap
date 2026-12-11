// 検討ページの画面に出す値を、集計の結果から作る純関数。部品（.tsx）は、ここが返す文字と数を並べるだけにする。

import type { CrossfilterResult } from "../../core/study-20/crossfilter";
import {
  type Facility,
  FIRE_FACILITY_TYPE_LABELS,
  type MeshTable,
} from "../../core/study-20/mesh-table";
import {
  columnOf,
  formatPeople,
  formatShare,
  formatValue,
  VAR_KEYS,
  VARS,
  type VarKey,
  valuePosition,
} from "../../core/study-20/vars";
import type { RankRow } from "../charts/RankBars";

const COUNT = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });

/** メッシュの数や台数などの、整数の書き方 */
export const formatCount = (value: number): string => COUNT.format(Math.round(value));

/** 集計値の1枠。value が大きな数字、note がその下の比べる値 */
export type Kpi = { readonly label: string; readonly value: string; readonly note: string };

/** 右の列のいちばん上に並べる集計値 */
export const kpis = (
  result: CrossfilterResult,
  thresholdMin: number,
  hasTime: boolean,
): readonly Kpi[] => [
  {
    label: "条件を満たすメッシュの人口",
    value: `${formatPeople(result.pop)} 人`,
    note: `対象のメッシュの合計 ${formatPeople(result.totalPop)} 人の ${formatShare(result.pop / result.totalPop)}`,
  },
  {
    label: "条件を満たすメッシュの数",
    value: formatCount(result.count),
    note: `対象の ${formatCount(result.totalCount)} メッシュの ${formatShare(result.count / result.totalCount)}`,
  },
  hasTime
    ? {
        label: `うち、消防から ${thresholdMin} 分以上の人口`,
        value: `${formatPeople(result.popOver)} 人`,
        note: `条件を満たす人口の ${formatShare(result.popOver / result.pop)}。条件なしでは ${formatPeople(result.totalPopOver)} 人`,
      }
    : {
        label: `うち、消防から ${thresholdMin} 分以上の人口`,
        value: "—",
        note: "このメッシュの大きさでは、到達時間のデータがない",
      },
];

/** 同じ名前の署があるので（南部消防署など）、消防本部の名前を添えて区別する */
const duplicatedNames = (facilities: readonly Facility[]): ReadonlySet<string> => {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const { name } of facilities) {
    if (seen.has(name)) duplicated.add(name);
    seen.add(name);
  }
  return duplicated;
};

/**
 * 施設ごとの棒の行。その施設が最寄りのメッシュの人口を、ほかの条件を満たす分の多い順に limit 行まで並べる。
 * 選んでいる施設は、順位が下でも末尾に足す（棒から選択を外せるようにする）。
 */
export const rankRows = (
  facilities: readonly Facility[],
  result: CrossfilterResult,
  selected: readonly number[],
  limit: number,
): readonly RankRow[] => {
  const duplicated = duplicatedNames(facilities);
  const { all, pass } = result.facilityPop;
  const order = facilities
    .map((f) => f.idx)
    .sort((a, b) => (pass[b] ?? 0) - (pass[a] ?? 0) || (all[b] ?? 0) - (all[a] ?? 0) || a - b);
  const top = order.slice(0, limit);
  const shown = [...top, ...selected.filter((idx) => !top.includes(idx))];
  return shown.flatMap((idx) => {
    const facility = facilities[idx];
    if (facility === undefined) return [];
    return [
      {
        key: idx,
        label: duplicated.has(facility.name)
          ? `${facility.name}（${facility.hqName}）`
          : facility.name,
        all: all[idx] ?? 0,
        pass: pass[idx] ?? 0,
        selected: selected.includes(idx),
      },
    ];
  });
};

/** カードの1行 */
export type CardRow = { readonly label: string; readonly value: string };

export type CardText = {
  readonly title: string;
  readonly subtitle: string;
  readonly rows: readonly CardRow[];
};

const ambulanceText = (facility: Facility): string => {
  if (facility.ambulances === null) return "台数は不明";
  if (facility.ambulances === 0) return "なし";
  return `${facility.ambulances} 台`;
};

/**
 * 施設の属性のカード。施設の表にある属性と、その施設が最寄りのメッシュの集計を並べる。
 * 集計は、施設ごとの棒と同じ値である（「ほかの条件を満たす分」は、施設の選択そのものを条件に数えない）。
 * 時間のデータがないメッシュの大きさでは、最寄りが決まらないので、集計を出さない。
 *
 * 人口を救急車の台数で割った値は出さない。最寄りの判定は救急車のない施設も含めて行っていて、
 * 人口は選んだ年の推計、台数は基準日の値なので、その施設が受け持つ負荷とは読めないからである。
 */
export const facilityCard = (
  facility: Facility,
  result: CrossfilterResult,
  hasTime: boolean,
): CardText => {
  const { idx } = facility;
  const pop = result.facilityPop.all[idx] ?? 0;
  const popPass = result.facilityPop.pass[idx] ?? 0;
  const meshes = result.facilityMeshes.all[idx] ?? 0;
  const meshesPass = result.facilityMeshes.pass[idx] ?? 0;
  return {
    title: facility.name,
    subtitle:
      facility.type === "hq"
        ? FIRE_FACILITY_TYPE_LABELS.hq
        : `${FIRE_FACILITY_TYPE_LABELS[facility.type]}、${facility.hqName}${facility.withHq ? "（本部と同じ場所）" : ""}`,
    rows: [
      {
        label:
          facility.ambulancesAsOf === null ? "救急車" : `救急車（${facility.ambulancesAsOf} 時点）`,
        value: ambulanceText(facility),
      },
      ...(hasTime
        ? [
            { label: "ここが最寄りのメッシュ", value: formatCount(meshes) },
            { label: "うち、ほかの条件を満たす分", value: formatCount(meshesPass) },
            { label: "ここが最寄りのメッシュの人口", value: `${formatPeople(pop)} 人` },
            { label: "うち、ほかの条件を満たす分", value: `${formatPeople(popPass)} 人` },
          ]
        : []),
    ],
  };
};

/** ポインタの下のメッシュのカード */
export const meshCard = (
  table: MeshTable,
  index: number,
  facilities: readonly Facility[],
): CardText => {
  const facility = facilities[table.facilityIdx[index] ?? -1];
  return {
    title: `メッシュ ${table.code[index] ?? ""}`,
    subtitle: "",
    rows: [
      ...VAR_KEYS.map((key) => {
        const def = VARS[key];
        const value = columnOf(table, key)[index] ?? Number.NaN;
        return {
          label: def.shortLabel,
          value: Number.isNaN(value) ? "—" : `${formatValue(def, value)} ${def.unit}`,
        };
      }),
      { label: "最寄りの消防の施設", value: facility?.name ?? "—" },
    ],
  };
};

/** メッシュの値の、軸の上の位置（ビンの単位）。メッシュがないか、値がなければ null */
export const markerAt = (table: MeshTable, key: VarKey, index: number): number | null => {
  if (index < 0) return null;
  const position = valuePosition(VARS[key], columnOf(table, key)[index] ?? Number.NaN);
  return Number.isNaN(position) ? null : position;
};
