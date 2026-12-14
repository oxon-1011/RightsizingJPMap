// 検討ページの画面に出す値を、集計の結果から作る純関数。部品（.tsx）は、ここが返す文字と数を並べるだけにする。

import type { CrossfilterResult } from "../../core/study-20/crossfilter";
import { FACILITY_KIND_NOUNS, type FacilityKind } from "../../core/study-20/data";
import {
  type FacilitiesByKind,
  type Facility,
  FIRE_FACILITY_TYPE_LABELS,
  type FireFacility,
  type Hospital,
  type MeshNearest,
  type MeshTable,
} from "../../core/study-20/mesh-table";
import {
  columnOf,
  formatPeople,
  formatShare,
  formatValue,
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

/** しきい値以上の人口の見出し。時間の向きに合わせて、消防は「から」、病院は「まで」と書く */
const overLabel = (kind: FacilityKind, thresholdMin: number): string =>
  kind === "fire"
    ? `うち、消防から ${thresholdMin} 分以上の人口`
    : `うち、病院まで ${thresholdMin} 分以上の人口`;

/** 右の列のいちばん上に並べる集計値 */
export const kpis = (
  result: CrossfilterResult,
  thresholdMin: number,
  hasTime: boolean,
  kind: FacilityKind,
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
        label: overLabel(kind, thresholdMin),
        value: `${formatPeople(result.popOver)} 人`,
        note: `条件を満たす人口の ${formatShare(result.popOver / result.pop)}。条件なしでは ${formatPeople(result.totalPopOver)} 人`,
      }
    : {
        label: overLabel(kind, thresholdMin),
        value: "—",
        note: "このメッシュの大きさと施設の種類の組では、到達時間のデータがない",
      },
];

/** 同じ名前の署があるので（南部消防署など）、消防本部の名前を添えて区別する。病院は、名前が重ならない */
const duplicatedNames = (facilities: readonly Facility[]): ReadonlySet<string> => {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const { name } of facilities) {
    if (seen.has(name)) duplicated.add(name);
    seen.add(name);
  }
  return duplicated;
};

/** 施設の名前。同じ名前の消防の施設には、消防本部の名前を添える */
const facilityLabel = (facility: Facility, duplicated: ReadonlySet<string>): string =>
  facility.kind === "fire" && duplicated.has(facility.name)
    ? `${facility.name}（${facility.hqName}）`
    : facility.name;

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
        label: facilityLabel(facility, duplicated),
        all: all[idx] ?? 0,
        pass: pass[idx] ?? 0,
        selected: selected.includes(idx),
      },
    ];
  });
};

/** カードの1行。stacked の行は、見出しの下に値を置く（施設の名前や所在地のように、長い値のため） */
export type CardRow = {
  readonly label: string;
  readonly value: string;
  readonly stacked?: boolean;
};

export type CardText = {
  readonly title: string;
  readonly subtitle: string;
  readonly rows: readonly CardRow[];
};

const ambulanceText = (facility: FireFacility): string => {
  if (facility.ambulances === null) return "台数は不明";
  if (facility.ambulances === 0) return "なし";
  return `${facility.ambulances} 台`;
};

const fireRows = (facility: FireFacility): readonly CardRow[] => [
  {
    label:
      facility.ambulancesAsOf === null ? "救急車" : `救急車（${facility.ambulancesAsOf} 時点）`,
    value: ambulanceText(facility),
  },
];

const hospitalRows = (facility: Hospital): readonly CardRow[] => [
  { label: "所在地", value: facility.address, stacked: true },
  {
    label: `病床（${facility.asOf} 時点）`,
    value: facility.beds === null ? "数は不明" : `${formatCount(facility.beds)} 床`,
  },
];

const facilitySubtitle = (facility: Facility): string => {
  if (facility.kind === "medical") return "病院";
  if (facility.type === "hq") return FIRE_FACILITY_TYPE_LABELS.hq;
  return `${FIRE_FACILITY_TYPE_LABELS[facility.type]}、${facility.hqName}${facility.withHq ? "（本部と同じ場所）" : ""}`;
};

/**
 * 施設の属性のカード。施設の表にある属性と、その施設が最寄りのメッシュの集計を並べる。
 * 集計は、施設ごとの棒と同じ値である（「ほかの条件を満たす分」は、施設の選択そのものを条件に数えない）。
 * 時間のデータがない組（メッシュの大きさと施設の種類）では、最寄りが決まらないので、集計を出さない。
 *
 * 人口を救急車の台数や病床の数で割った値は出さない。最寄りの判定は救急車のない施設も含めて行っていて、
 * 人口は選んだ年の推計、台数と病床は基準日の値なので、その施設が受け持つ負荷とは読めないからである。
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
    subtitle: facilitySubtitle(facility),
    rows: [
      ...(facility.kind === "fire" ? fireRows(facility) : hospitalRows(facility)),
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

/** メッシュのカードに出す変数。時間は、施設の種類ごとの行で出す */
const MESH_CARD_VARS = ["pop", "change", "aging"] as const;

/** 時間（分）と道のりの距離（km）。どちらかがなければ「—」 */
const formatTimeAndDistance = (timeMin: number, distanceKm: number): string =>
  Number.isNaN(timeMin) || Number.isNaN(distanceKm)
    ? "—"
    : `${Math.round(timeMin)} 分、${distanceKm.toFixed(1)} km`;

/** 最寄りの施設の2行。名前の行と、時間と距離の行 */
const nearestRows = (
  kind: FacilityKind,
  nearest: MeshNearest,
  index: number,
  facilities: FacilitiesByKind,
): readonly CardRow[] => {
  const columns = nearest[kind];
  const facility = facilities[kind][columns.idx[index] ?? -1];
  return [
    {
      label: `最寄りの${FACILITY_KIND_NOUNS[kind]}`,
      value:
        facility === undefined ? "—" : facilityLabel(facility, duplicatedNames(facilities[kind])),
      stacked: true,
    },
    {
      label: kind === "fire" ? "そこからここまで" : "ここからそこまで",
      value: formatTimeAndDistance(
        columns.timeMin[index] ?? Number.NaN,
        columns.distanceKm[index] ?? Number.NaN,
      ),
    },
  ];
};

/**
 * ポインタの下のメッシュのカード。人口の値のあとに、最寄りの消防の施設と病院を、名前、時間、距離で出す。
 * 最後の行は、消防の施設からこのメッシュまでと、このメッシュから病院までの時間の合計である。
 * 走る時間だけの合計で、通報の受け付け、出場の準備、現場での活動の時間は入っていない。
 */
export const meshCard = (
  table: MeshTable,
  nearest: MeshNearest,
  index: number,
  facilities: FacilitiesByKind,
): CardText => {
  // 上の2行に出す分（四捨五入した値）を足す。もとの値を足してから丸めると、8 分と 9 分の合計が 18 分になることがある
  const total =
    Math.round(nearest.fire.timeMin[index] ?? Number.NaN) +
    Math.round(nearest.medical.timeMin[index] ?? Number.NaN);
  return {
    title: `メッシュ ${table.code[index] ?? ""}`,
    subtitle: "",
    rows: [
      ...MESH_CARD_VARS.map((key) => {
        const def = VARS[key];
        const value = columnOf(table, key)[index] ?? Number.NaN;
        return {
          label: def.shortLabel,
          value: Number.isNaN(value) ? "—" : `${formatValue(def, value)} ${def.unit}`,
        };
      }),
      ...nearestRows("fire", nearest, index, facilities),
      ...nearestRows("medical", nearest, index, facilities),
      {
        label: "消防 → ここ → 病院の合計",
        value: Number.isNaN(total) ? "—" : `${total} 分`,
      },
    ],
  };
};

/** メッシュの値の、軸の上の位置（ビンの単位）。メッシュがないか、値がなければ null */
export const markerAt = (table: MeshTable, key: VarKey, index: number): number | null => {
  if (index < 0) return null;
  const position = valuePosition(VARS[key], columnOf(table, key)[index] ?? Number.NaN);
  return Number.isNaN(position) ? null : position;
};
