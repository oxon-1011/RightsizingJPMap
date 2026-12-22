// メッシュの表（1行が1メッシュ）と施設の表の形。画面の設定から app が作り、core の関数に渡す。

import { err, ok, type Result } from "../result";
import {
  CONDITIONS,
  type Condition,
  type ConditionChoice,
  type FacilityKind,
  isCondition,
} from "./data";

/**
 * メッシュごとの、最寄りの施設。列の長さと順序は、メッシュの表と同じである。
 * 時間は、消防では施設からメッシュの中心まで、病院ではメッシュの中心から施設までを、車で走る時間である。
 */
export type NearestColumns = {
  /** 時間（分）。リンクテーブルに行のないメッシュは NaN */
  readonly timeMin: Float32Array;
  /** 道のりの距離（km）。リンクテーブルに行のないメッシュは NaN */
  readonly distanceKm: Float32Array;
  /** 施設の番号（施設の表の添字）。なければ -1 */
  readonly idx: Int16Array;
};

/** 施設の種類ごとの、最寄りの施設 */
export type MeshNearest = Readonly<Record<FacilityKind, NearestColumns>>;

/**
 * 問い合わせの結果。列は型付き配列で、どれも長さは length、順序はメッシュコードの昇順である。
 * 値のない欄は NaN、最寄りの施設がない欄は -1 にする。
 */
export type MeshBase = {
  readonly length: number;
  readonly code: Uint32Array;
  /** メッシュの中心 */
  readonly lon: Float64Array;
  readonly lat: Float64Array;
  /** 選んだ年の人口。0 のメッシュもある（比べる年に人がいて、選んだ年にいないメッシュ） */
  readonly pop: Float32Array;
  /** 人口の変化率（%）。比べる年の人口が 0 のメッシュは NaN */
  readonly changePct: Float32Array;
  /** 高齢化率（%）。年齢の区分の合計が 0 のメッシュは NaN */
  readonly agingPct: Float32Array;
  /** 推計搬送人員（人/年）。秘匿の印のあるメッシュは NaN */
  readonly demand: Float32Array;
  /** 種類ごとの、最寄りの施設。病院は、すべての病院を候補にしたもの */
  readonly nearest: MeshNearest;
  /** 傷病ごとの、その傷病に対応する病院だけを候補にした最寄り */
  readonly nearestByCondition: Readonly<Record<Condition, NearestColumns>>;
};

/**
 * 現場での活動の時間（分）。現場に着いてから現場を出るまでで、どのメッシュにも同じ値を足す。
 * 総務省消防庁「令和7年版 救急・救助の現況」の第38図（令和6年中、全国）の、現場到着から接触までの 1.3 分、
 * 接触から車内収容までの 6.8 分、車内収容から現場出発までの 12.2 分を足した 20.3 分を、分の単位に丸めた。
 * 長野県だけの値は、公表されていない。
 */
export const ON_SCENE_MIN = 20;

/**
 * 総所要時間（分）。消防の施設からメッシュまでの時間、現場での活動の時間、メッシュから病院までの時間の合計である。
 * 消防の施設を出てから病院に着くまでにあたる。通報から出場までと、病院に着いてから引き継ぐまでは入らない。
 * どちらかの時間がないメッシュは NaN にする。
 */
export const totalMinOf = ({ fire, medical }: MeshNearest): Float32Array =>
  fire.timeMin.map((time, i) => time + ON_SCENE_MIN + (medical.timeMin[i] ?? Number.NaN));

/**
 * メッシュの表。問い合わせの結果に、総所要時間の列を足したもの。
 * nearest の病院は、選んだ傷病に対応する病院だけでの最寄りである。
 */
export type MeshTable = Omit<MeshBase, "nearestByCondition"> & {
  /** 総所要時間（分）。消防か病院のどちらかの時間がないメッシュは NaN */
  readonly totalMin: Float32Array;
};

/** 問い合わせの結果と、選んだ傷病から、メッシュの表を作る。もとの列は写さず、同じ配列を指す */
export const meshTableOf = (
  { nearestByCondition, ...base }: MeshBase,
  condition: ConditionChoice,
): MeshTable => {
  const nearest: MeshNearest =
    condition === "any"
      ? base.nearest
      : { fire: base.nearest.fire, medical: nearestByCondition[condition] };
  return { ...base, nearest, totalMin: totalMinOf(nearest) };
};

/** 施設の種類と番号の組。番号は、種類ごとの施設の表の添字である */
export type FacilityRef = { readonly kind: FacilityKind; readonly idx: number };

/** 消防の施設の種別（もとのデータの facility_kind） */
export type FireFacilityType = "hq" | "fire_station" | "branch" | "sub_office";

export const FIRE_FACILITY_TYPE_LABELS: Readonly<Record<FireFacilityType, string>> = {
  hq: "消防本部",
  fire_station: "消防署",
  branch: "分署",
  sub_office: "出張所",
};

type FacilityCommon = {
  /** 施設の表の添字。メッシュの表の最寄りの施設の番号（nearest の idx）と対応する */
  readonly idx: number;
  /** もとのデータの施設の ID。番号と違い、データを書き出し直しても変わらない。同じ場所の施設をまとめた拠点は、いくつも持つ */
  readonly ids: readonly string[];
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
};

/** 消防の施設。同じ座標の施設（同じ建物にある消防本部と消防署など）は、1つにまとめてある */
export type FireFacility = FacilityCommon & {
  readonly kind: "fire";
  readonly type: FireFacilityType;
  /** 消防本部の名前。消防本部（type が hq）は署の名前を持たないので、name にもこれが入る */
  readonly hqName: string;
  /** 消防本部が同じ場所にあるか。type が hq の施設では false */
  readonly withHq: boolean;
  /** 救急車の台数。同じ場所の施設の合計。分からない施設は null */
  readonly ambulances: number | null;
  /** 救急車の台数を確かめた日（YYYY-MM-DD）。分からない施設は null */
  readonly ambulancesAsOf: string | null;
};

/** 病院。診療所と歯科診療所は入れていない */
export type Hospital = FacilityCommon & {
  readonly kind: "medical";
  readonly address: string;
  /** 病床の数の合計。もとのデータに値のない施設は null */
  readonly beds: number | null;
  /** もとのデータの基準日（YYYY-MM-DD） */
  readonly asOf: string;
  /** 対応する傷病。どれにも対応しない病院は空 */
  readonly conditions: readonly Condition[];
};

export type Facility = FireFacility | Hospital;

/** 種類ごとの施設の表 */
export type FacilitiesByKind = Readonly<Record<FacilityKind, readonly Facility[]>>;

/** 選んだ傷病での、最寄りの候補になる施設か。消防の施設は、傷病によらず候補になる */
export const isCandidate = (facility: Facility, condition: ConditionChoice): boolean =>
  facility.kind === "fire" || condition === "any" || facility.conditions.includes(condition);

export const NO_FACILITIES: FacilitiesByKind = { fire: [], medical: [] };

export const isFireFacilityType = (value: unknown): value is FireFacilityType =>
  value === "hq" || value === "fire_station" || value === "branch" || value === "sub_office";

/** 最寄りの施設の3つの列を取り出す。key は sql.ts の NearestKey */
const nearestFromColumns = (
  numRows: number,
  columns: ReadonlyMap<string, unknown>,
  key: string,
): Result<NearestColumns, string> => {
  const timeMin = columns.get(`${key}_time_min`);
  const distanceKm = columns.get(`${key}_distance_km`);
  const idx = columns.get(`${key}_idx`);
  if (!(timeMin instanceof Float32Array)) return err(`${key}_time_min が Float32Array でない`);
  if (!(distanceKm instanceof Float32Array)) {
    return err(`${key}_distance_km が Float32Array でない`);
  }
  if (!(idx instanceof Int16Array)) return err(`${key}_idx が Int16Array でない`);
  if ([timeMin, distanceKm, idx].some((column) => column.length !== numRows)) {
    return err("列の長さが行の数と違う");
  }
  return ok({ timeMin, distanceKm, idx });
};

/**
 * 問い合わせ（sql.ts の meshTableSql）の結果の列から、メッシュの表のもとを作る。
 * 列がないか、型付き配列の種類か長さが違えば、どの列かを返す。
 */
export const meshBaseFromColumns = (
  numRows: number,
  columns: ReadonlyMap<string, unknown>,
): Result<MeshBase, string> => {
  const code = columns.get("mesh_code");
  const lon = columns.get("lon");
  const lat = columns.get("lat");
  const pop = columns.get("pop");
  const changePct = columns.get("change_pct");
  const agingPct = columns.get("aging_pct");
  const demand = columns.get("demand");
  if (!(code instanceof Uint32Array)) return err("mesh_code が Uint32Array でない");
  if (!(lon instanceof Float64Array)) return err("lon が Float64Array でない");
  if (!(lat instanceof Float64Array)) return err("lat が Float64Array でない");
  if (!(pop instanceof Float32Array)) return err("pop が Float32Array でない");
  if (!(changePct instanceof Float32Array)) return err("change_pct が Float32Array でない");
  if (!(agingPct instanceof Float32Array)) return err("aging_pct が Float32Array でない");
  if (!(demand instanceof Float32Array)) return err("demand が Float32Array でない");
  if ([code, lon, lat, pop, changePct, agingPct, demand].some((c) => c.length !== numRows)) {
    return err("列の長さが行の数と違う");
  }
  const read = (key: string) => nearestFromColumns(numRows, columns, key);
  const fire = read("fire");
  if (!fire.ok) return fire;
  const medical = read("medical");
  if (!medical.ok) return medical;
  const byCondition: Partial<Record<Condition, NearestColumns>> = {};
  for (const condition of CONDITIONS) {
    const nearest = read(`medical_${condition}`);
    if (!nearest.ok) return nearest;
    byCondition[condition] = nearest.value;
  }
  const {
    severe,
    stroke,
    myocardial_infarction: myocardialInfarction,
    aortic_dissection: aorticDissection,
    perinatal,
    child,
  } = byCondition;
  if (
    severe === undefined ||
    stroke === undefined ||
    myocardialInfarction === undefined ||
    aorticDissection === undefined ||
    perinatal === undefined ||
    child === undefined
  ) {
    return err("傷病ごとの最寄りの病院の列がない");
  }
  return ok({
    length: numRows,
    code,
    lon,
    lat,
    pop,
    changePct,
    agingPct,
    demand,
    nearest: { fire: fire.value, medical: medical.value },
    nearestByCondition: {
      severe,
      stroke,
      myocardial_infarction: myocardialInfarction,
      aortic_dissection: aorticDissection,
      perinatal,
      child,
    },
  });
};

type Row = Readonly<Record<string, unknown>>;

/** 空白で区切った施設の ID。1つもなければ null */
const facilityIdsOf = (value: unknown): readonly string[] | null =>
  typeof value === "string" && value !== "" ? value.split(" ") : null;

const fireFacilityFromRow = (row: Row, index: number): Result<FireFacility, string> => {
  const {
    facility_idx: idx,
    facility_ids: facilityIds,
    facility_kind: type,
    hq_name: hqName,
    station_name: stationName,
    with_hq: withHq,
    lon,
    lat,
    ambulance_count: ambulances,
    ambulance_as_of: ambulancesAsOf,
  } = row;
  if (idx !== index) return err(`施設の番号が連番でない: ${index} 行め`);
  const ids = facilityIdsOf(facilityIds);
  if (ids === null) return err(`施設の ID がない: ${index} 行め`);
  if (!isFireFacilityType(type)) return err(`施設の種別が違う: ${index} 行め`);
  if (typeof hqName !== "string") return err(`消防本部の名前がない: ${index} 行め`);
  if (typeof withHq !== "boolean") return err(`with_hq が真偽値でない: ${index} 行め`);
  if (typeof lon !== "number" || typeof lat !== "number") {
    return err(`座標が数でない: ${index} 行め`);
  }
  if (stationName !== null && typeof stationName !== "string") {
    return err(`署の名前が文字列でない: ${index} 行め`);
  }
  if (ambulances !== null && typeof ambulances !== "number") {
    return err(`救急車の台数が数でない: ${index} 行め`);
  }
  if (ambulancesAsOf !== null && typeof ambulancesAsOf !== "string") {
    return err(`救急車の台数の基準日が文字列でない: ${index} 行め`);
  }
  return ok({
    kind: "fire",
    idx,
    ids,
    type,
    hqName,
    name: stationName ?? hqName,
    withHq,
    lon,
    lat,
    ambulances,
    ambulancesAsOf,
  });
};

const hospitalFromRow = (row: Row, index: number): Result<Hospital, string> => {
  const {
    facility_idx: idx,
    facility_ids: facilityIds,
    facility_name: name,
    address,
    lon,
    lat,
    bed_total: beds,
    as_of: asOf,
    conditions,
  } = row;
  if (idx !== index) return err(`施設の番号が連番でない: ${index} 行め`);
  const ids = facilityIdsOf(facilityIds);
  if (ids === null) return err(`施設の ID がない: ${index} 行め`);
  if (typeof name !== "string") return err(`病院の名前がない: ${index} 行め`);
  if (typeof address !== "string") return err(`病院の所在地がない: ${index} 行め`);
  if (typeof lon !== "number" || typeof lat !== "number") {
    return err(`座標が数でない: ${index} 行め`);
  }
  if (beds !== null && typeof beds !== "number") return err(`病床の数が数でない: ${index} 行め`);
  if (typeof asOf !== "string") return err(`基準日が文字列でない: ${index} 行め`);
  if (typeof conditions !== "string") return err(`対応する傷病が文字列でない: ${index} 行め`);
  const names = conditions === "" ? [] : conditions.split(" ");
  const known = names.filter(isCondition);
  if (known.length !== names.length) return err(`知らない傷病がある: ${index} 行め`);
  return ok({ kind: "medical", idx, ids, name, address, lon, lat, beds, asOf, conditions: known });
};

/**
 * 問い合わせ（sql.ts の FACILITIES_SQL）の結果の行から、施設の表を作る。
 * 行は施設の番号の順で、番号は 0 からの連番でなければならない（メッシュの表の最寄りの施設の番号を、添字として使う）。
 */
export const facilitiesFromRows = (
  kind: FacilityKind,
  rows: readonly Row[],
): Result<readonly Facility[], string> => {
  const out: Facility[] = [];
  for (const [index, row] of rows.entries()) {
    const facility =
      kind === "fire" ? fireFacilityFromRow(row, index) : hospitalFromRow(row, index);
    if (!facility.ok) return facility;
    out.push(facility.value);
  }
  return ok(out);
};
