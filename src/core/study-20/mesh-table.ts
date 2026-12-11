// メッシュの表（1行が1メッシュ）と施設の表の形。画面の設定から app が作り、core の関数に渡す。

import { err, ok, type Result } from "../result";

/**
 * メッシュの表。列は型付き配列で、どれも長さは length、順序はメッシュコードの昇順である。
 * 値のない欄は NaN、最寄りの施設がない欄は -1 にする。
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
  /** 最寄りの施設からの時間（分）。リンクテーブルがなければ、すべて NaN */
  readonly timeMin: Float32Array;
  /** 最寄りの施設の番号（施設の表の添字）。なければ -1 */
  readonly facilityIdx: Int16Array;
};

/** 消防の施設の種別（もとのデータの facility_kind） */
export type FireFacilityType = "hq" | "fire_station" | "branch" | "sub_office";

export const FIRE_FACILITY_TYPE_LABELS: Readonly<Record<FireFacilityType, string>> = {
  hq: "消防本部",
  fire_station: "消防署",
  branch: "分署",
  sub_office: "出張所",
};

/**
 * 施設。同じ座標の施設（同じ建物にある消防本部と消防署など）は、1つにまとめてある。
 * idx は施設の表の添字で、メッシュの表の facilityIdx と対応する。
 */
export type Facility = {
  readonly idx: number;
  readonly type: FireFacilityType;
  /** 消防本部の名前 */
  readonly hqName: string;
  /** 署の名前。消防本部（type が hq）は持たないので、消防本部の名前を入れる */
  readonly name: string;
  /** 消防本部が同じ場所にあるか。type が hq の施設では false */
  readonly withHq: boolean;
  readonly lon: number;
  readonly lat: number;
  /** 救急車の台数。同じ場所の施設の合計。分からない施設は null */
  readonly ambulances: number | null;
  /** 救急車の台数を確かめた日（YYYY-MM-DD）。分からない施設は null */
  readonly ambulancesAsOf: string | null;
};

export const isFireFacilityType = (value: unknown): value is FireFacilityType =>
  value === "hq" || value === "fire_station" || value === "branch" || value === "sub_office";

/**
 * 問い合わせ（sql.ts の meshTableSql）の結果の列から、メッシュの表を作る。
 * 列がないか、型付き配列の種類か長さが違えば、どの列かを返す。
 */
export const meshTableFromColumns = (
  numRows: number,
  columns: ReadonlyMap<string, unknown>,
): Result<MeshTable, string> => {
  const code = columns.get("mesh_code");
  const lon = columns.get("lon");
  const lat = columns.get("lat");
  const pop = columns.get("pop");
  const changePct = columns.get("change_pct");
  const agingPct = columns.get("aging_pct");
  const timeMin = columns.get("time_min");
  const facilityIdx = columns.get("facility_idx");
  if (!(code instanceof Uint32Array)) return err("mesh_code が Uint32Array でない");
  if (!(lon instanceof Float64Array)) return err("lon が Float64Array でない");
  if (!(lat instanceof Float64Array)) return err("lat が Float64Array でない");
  if (!(pop instanceof Float32Array)) return err("pop が Float32Array でない");
  if (!(changePct instanceof Float32Array)) return err("change_pct が Float32Array でない");
  if (!(agingPct instanceof Float32Array)) return err("aging_pct が Float32Array でない");
  if (!(timeMin instanceof Float32Array)) return err("time_min が Float32Array でない");
  if (!(facilityIdx instanceof Int16Array)) return err("facility_idx が Int16Array でない");
  const table: MeshTable = {
    length: numRows,
    code,
    lon,
    lat,
    pop,
    changePct,
    agingPct,
    timeMin,
    facilityIdx,
  };
  const lengths = [code, lon, lat, pop, changePct, agingPct, timeMin, facilityIdx];
  if (lengths.some((column) => column.length !== numRows)) return err("列の長さが行の数と違う");
  return ok(table);
};

/**
 * 問い合わせ（sql.ts の FACILITIES_SQL）の結果の行から、施設の表を作る。
 * 行は施設の番号の順で、番号は 0 からの連番でなければならない（メッシュの表の facilityIdx が添字として使う）。
 */
export const facilitiesFromRows = (
  rows: readonly Readonly<Record<string, unknown>>[],
): Result<readonly Facility[], string> => {
  const out: Facility[] = [];
  for (const [index, row] of rows.entries()) {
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
    out.push({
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
  }
  return ok(out);
};
