// メッシュの表（1行が1メッシュ）と施設の表の形。画面の設定から app が作り、core の関数に渡す。

import { err, ok, type Result } from "../result";
import { FACILITY_KINDS, type FacilityKind } from "./data";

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
 * メッシュの表。列は型付き配列で、どれも長さは length、順序はメッシュコードの昇順である。
 * 値のない欄は NaN、最寄りの施設がない欄は -1 にする。
 * timeMin と facilityIdx は、画面で選んだ種類の施設のものである（meshTableOf が選ぶ）。
 */
export type MeshTable = {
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
  /** 最寄りの施設との間の時間（分）。リンクテーブルがなければ、すべて NaN */
  readonly timeMin: Float32Array;
  /** 最寄りの施設の番号（施設の表の添字）。なければ -1 */
  readonly facilityIdx: Int16Array;
};

/** 問い合わせの結果。施設の種類によらない列と、種類ごとの最寄りの施設を持つ */
export type MeshBase = Omit<MeshTable, "timeMin" | "facilityIdx"> & {
  readonly nearest: MeshNearest;
};

/** 選んだ種類の施設の時間と番号を持つ、メッシュの表を作る。列は写さず、同じ配列を指す */
export const meshTableOf = ({ nearest, ...common }: MeshBase, kind: FacilityKind): MeshTable => ({
  ...common,
  timeMin: nearest[kind].timeMin,
  facilityIdx: nearest[kind].idx,
});

/** 消防の施設の種別（もとのデータの facility_kind） */
export type FireFacilityType = "hq" | "fire_station" | "branch" | "sub_office";

export const FIRE_FACILITY_TYPE_LABELS: Readonly<Record<FireFacilityType, string>> = {
  hq: "消防本部",
  fire_station: "消防署",
  branch: "分署",
  sub_office: "出張所",
};

type FacilityCommon = {
  /** 施設の表の添字。メッシュの表の facilityIdx と対応する */
  readonly idx: number;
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
};

export type Facility = FireFacility | Hospital;

/** 種類ごとの施設の表 */
export type FacilitiesByKind = Readonly<Record<FacilityKind, readonly Facility[]>>;

export const NO_FACILITIES: FacilitiesByKind = { fire: [], medical: [] };

export const isFireFacilityType = (value: unknown): value is FireFacilityType =>
  value === "hq" || value === "fire_station" || value === "branch" || value === "sub_office";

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
  if (!(code instanceof Uint32Array)) return err("mesh_code が Uint32Array でない");
  if (!(lon instanceof Float64Array)) return err("lon が Float64Array でない");
  if (!(lat instanceof Float64Array)) return err("lat が Float64Array でない");
  if (!(pop instanceof Float32Array)) return err("pop が Float32Array でない");
  if (!(changePct instanceof Float32Array)) return err("change_pct が Float32Array でない");
  if (!(agingPct instanceof Float32Array)) return err("aging_pct が Float32Array でない");
  const lengths: { readonly length: number }[] = [code, lon, lat, pop, changePct, agingPct];
  const nearest: Partial<Record<FacilityKind, NearestColumns>> = {};
  for (const kind of FACILITY_KINDS) {
    const timeMin = columns.get(`${kind}_time_min`);
    const distanceKm = columns.get(`${kind}_distance_km`);
    const idx = columns.get(`${kind}_idx`);
    if (!(timeMin instanceof Float32Array)) return err(`${kind}_time_min が Float32Array でない`);
    if (!(distanceKm instanceof Float32Array)) {
      return err(`${kind}_distance_km が Float32Array でない`);
    }
    if (!(idx instanceof Int16Array)) return err(`${kind}_idx が Int16Array でない`);
    nearest[kind] = { timeMin, distanceKm, idx };
    lengths.push(timeMin, distanceKm, idx);
  }
  const { fire, medical } = nearest;
  if (fire === undefined || medical === undefined) return err("最寄りの施設の列がない");
  if (lengths.some((column) => column.length !== numRows)) return err("列の長さが行の数と違う");
  return ok({
    length: numRows,
    code,
    lon,
    lat,
    pop,
    changePct,
    agingPct,
    nearest: { fire, medical },
  });
};

type Row = Readonly<Record<string, unknown>>;

const fireFacilityFromRow = (row: Row, index: number): Result<FireFacility, string> => {
  const {
    facility_idx: idx,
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
    facility_name: name,
    address,
    lon,
    lat,
    bed_total: beds,
    as_of: asOf,
  } = row;
  if (idx !== index) return err(`施設の番号が連番でない: ${index} 行め`);
  if (typeof name !== "string") return err(`病院の名前がない: ${index} 行め`);
  if (typeof address !== "string") return err(`病院の所在地がない: ${index} 行め`);
  if (typeof lon !== "number" || typeof lat !== "number") {
    return err(`座標が数でない: ${index} 行め`);
  }
  if (beds !== null && typeof beds !== "number") return err(`病床の数が数でない: ${index} 行め`);
  if (typeof asOf !== "string") return err(`基準日が文字列でない: ${index} 行め`);
  return ok({ kind: "medical", idx, name, address, lon, lat, beds, asOf });
};

/**
 * 問い合わせ（sql.ts の FACILITIES_SQL）の結果の行から、施設の表を作る。
 * 行は施設の番号の順で、番号は 0 からの連番でなければならない（メッシュの表の facilityIdx が添字として使う）。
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
