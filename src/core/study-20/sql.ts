// DuckDB に渡す SQL の組み立て。表は、app が読み込みのときに次の名前で作る。
//   mesh（メッシュ）、mesh_pop（メッシュと年ごとの人口）、
//   nearest_<施設の種類>（メッシュごとの最寄りの施設）、facilities_<施設の種類>（施設）、
//   nearest_medical_<傷病>（その傷病に対応する病院だけでの最寄り）
// 施設は、同じ座標の施設をまとめた「拠点」を単位にする（pipeline/study-20/README.md）。番号は site_idx である。

import { CONDITIONS, type Condition, FACILITY_KINDS, type FacilityKind } from "./data";

/** 人口の変化率の分母にする年（D8） */
export const BASE_YEAR = 2025;

/** 選べる年。2020 年は年齢の区分がないので、選べない */
export const YEARS = [2025, 2030, 2035, 2040, 2045, 2050, 2055, 2060, 2065, 2070] as const;

const assertYear = (year: number): void => {
  if (!YEARS.some((y) => y === year)) {
    throw new Error(`選べない年: ${year}`);
  }
};

/** 最寄りの表の種類。施設の種類ごとと、病院では傷病ごとにもある */
export type NearestKey = FacilityKind | `medical_${Condition}`;

export const NEAREST_KEYS: readonly NearestKey[] = [
  ...FACILITY_KINDS,
  ...CONDITIONS.map((condition) => `medical_${condition}` as const),
];

/**
 * メッシュの表（1行が1メッシュ）を作る問い合わせ。行はメッシュコードの昇順で、年を変えても行の集合は変わらない。
 *
 * - 対象は、比べる年（2025 年）に人のいるメッシュである。選んだ年に人がいなくなったメッシュも、変化率 −100% の行として残す。
 * - 高齢化率は、65 歳以上の人口 ÷ 総数（既存の画面と同じ）。その年に秘匿記号の付いたメッシュは、値なしにする。
 *   年齢の区分が自分のメッシュの値でないからである（docs/design/base-data.md の「秘匿と合算」、D7）。
 * - 推計搬送人員（demand）は、書き出しのときに計算してある。秘匿記号の付いたメッシュは、高齢化率と同じ理由で値なしである。
 * - 時間、距離、最寄りの施設は、施設の種類ごとの最寄りの表（順位 1 の行）から取る（D36）。行がなければ値なしにする。
 *   どの種類の施設も、どの傷病も、同じ問い合わせで読む。画面で施設の種類や傷病を切り替えても、問い合わせをやり直さない。
 */
export const meshTableSql = (year: number): string => {
  assertYear(year);
  const columns = NEAREST_KEYS.map(
    (key) => `
       coalesce(n_${key}.time_sec / 60.0, 'NaN')::FLOAT AS ${key}_time_min,
       coalesce(n_${key}.distance_km, 'NaN')::FLOAT AS ${key}_distance_km,
       coalesce(n_${key}.site_idx, -1)::SMALLINT AS ${key}_idx`,
  ).join(",");
  const joins = NEAREST_KEYS.map(
    (key) => `LEFT JOIN nearest_${key} n_${key} ON n_${key}.mesh_code = m.mesh_code`,
  ).join("\n");
  return `
SELECT m.mesh_code,
       m.lon,
       m.lat,
       p.ptn::FLOAT AS pop,
       ((p.ptn / b.ptn - 1) * 100)::FLOAT AS change_pct,
       coalesce(CASE WHEN NOT p.masked AND p.ptn > 0 THEN p.ptc / p.ptn * 100 END, 'NaN')::FLOAT AS aging_pct,
       coalesce(p.demand, 'NaN')::FLOAT AS demand,${columns}
FROM mesh m
JOIN mesh_pop b ON b.mesh_code = m.mesh_code AND b.year = ${BASE_YEAR}
JOIN mesh_pop p ON p.mesh_code = m.mesh_code AND p.year = ${year}
${joins}
WHERE b.ptn > 0
ORDER BY m.mesh_code`;
};

/** 施設の表を、番号の順に読む問い合わせ */
export const FACILITIES_SQL: Readonly<Record<FacilityKind, string>> = {
  fire: `
SELECT site_idx AS facility_idx, array_to_string(facility_ids, ' ') AS facility_ids, facility_kind, hq_name, station_name, with_hq, lon, lat, ambulance_count,
       strftime(ambulance_as_of_date, '%Y-%m-%d') AS ambulance_as_of
FROM facilities_fire
ORDER BY site_idx`,
  medical: `
SELECT site_idx AS facility_idx, facility_id AS facility_ids, facility_name, address, lon, lat, bed_total,
       strftime(as_of_date, '%Y-%m-%d') AS as_of,
       array_to_string(conditions, ' ') AS conditions
FROM facilities_medical
ORDER BY site_idx`,
};

/** 施設の種類ごとの表の名前 */
export type StudyTable =
  | "mesh"
  | "mesh_pop"
  | `nearest_${NearestKey}`
  | `facilities_${FacilityKind}`;

/** リンクテーブルのない組で使う、空の最寄りの表を作る文 */
export const emptyNearestSql = (key: NearestKey): string => `
CREATE OR REPLACE TABLE nearest_${key} (
  mesh_code UINTEGER, site_idx USMALLINT, time_sec USMALLINT, distance_km FLOAT
)`;

const FILE_NAME = /^[a-z0-9_]+\.parquet$/;

/** 登録したファイルから表を作る文。表の名前とファイルの名前は、コードに書いた値と目録の検査を通った値だけを渡す */
export const createTableSql = (table: StudyTable, file: string): string => {
  if (!FILE_NAME.test(file)) {
    throw new Error(`ファイルの名前が違う: ${file}`);
  }
  return `CREATE OR REPLACE TABLE ${table} AS SELECT * FROM read_parquet('${file}')`;
};

/**
 * 市町村の形（ベースデータの admin_geom）に、二次医療圏の名前を付けて読む問い合わせ。引数は、DuckDB に登録したファイルの名前である。
 * geometry は WKB で返る。対応表にない市町村は、area が NULL になる。
 */
export const medicalAreasSql = (geometryFile: string, areaFile: string): string => {
  if (!FILE_NAME.test(geometryFile) || !/^[a-z0-9_]+\.csv$/.test(areaFile)) {
    throw new Error(`ファイルの名前が違う: ${geometryFile}、${areaFile}`);
  }
  return `
SELECT g.code, a.area, g.geometry
FROM read_parquet('${geometryFile}') g
LEFT JOIN read_csv('${areaFile}', header = true, all_varchar = true) a ON a.lg_code5 = g.code
ORDER BY g.code`;
};
