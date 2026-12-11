// DuckDB に渡す SQL の組み立て。表は、app が読み込みのときに次の名前で作る。
//   mesh（メッシュ）、mesh_pop（メッシュと年ごとの人口）、nearest（メッシュごとの最寄りの施設）、facilities（施設）
// 施設は、同じ座標の施設をまとめた「拠点」を単位にする（pipeline/study-20/README.md）。番号は site_idx である。

/** 人口の変化率の分母にする年（D8） */
export const BASE_YEAR = 2025;

/** 選べる年。2020 年は年齢の区分がないので、選べない */
export const YEARS = [2025, 2030, 2035, 2040, 2045, 2050, 2055, 2060, 2065, 2070] as const;

const assertYear = (year: number): void => {
  if (!YEARS.some((y) => y === year)) {
    throw new Error(`選べない年: ${year}`);
  }
};

/**
 * メッシュの表（1行が1メッシュ）を作る問い合わせ。行はメッシュコードの昇順で、年を変えても行の集合は変わらない。
 *
 * - 対象は、比べる年（2025 年）に人のいるメッシュである。選んだ年に人がいなくなったメッシュも、変化率 −100% の行として残す。
 * - 高齢化率は、65 歳以上の人口 ÷ 総数（既存の画面と同じ）。その年に秘匿記号の付いたメッシュは、値なしにする。
 *   年齢の区分が自分のメッシュの値でないからである（docs/design/base-data.md の「秘匿と合算」、D7）。
 * - 時間と最寄りの施設は、最寄りの表（順位 1 の行）から取る（D36）。行がなければ値なしにする。
 */
export const meshTableSql = (year: number): string => {
  assertYear(year);
  return `
SELECT m.mesh_code,
       m.lon,
       m.lat,
       p.ptn::FLOAT AS pop,
       ((p.ptn / b.ptn - 1) * 100)::FLOAT AS change_pct,
       coalesce(CASE WHEN NOT p.masked AND p.ptn > 0 THEN p.ptc / p.ptn * 100 END, 'NaN')::FLOAT AS aging_pct,
       coalesce(n.time_sec / 60.0, 'NaN')::FLOAT AS time_min,
       coalesce(n.site_idx, -1)::SMALLINT AS facility_idx
FROM mesh m
JOIN mesh_pop b ON b.mesh_code = m.mesh_code AND b.year = ${BASE_YEAR}
JOIN mesh_pop p ON p.mesh_code = m.mesh_code AND p.year = ${year}
LEFT JOIN nearest n ON n.mesh_code = m.mesh_code
WHERE b.ptn > 0
ORDER BY m.mesh_code`;
};

/** 施設の表を、番号の順に読む問い合わせ */
export const FACILITIES_SQL = `
SELECT site_idx AS facility_idx, facility_kind, hq_name, station_name, with_hq, lon, lat, ambulance_count,
       strftime(ambulance_as_of_date, '%Y-%m-%d') AS ambulance_as_of
FROM facilities
ORDER BY site_idx`;

/** リンクテーブルのない組で使う、空の nearest の表を作る文 */
export const EMPTY_NEAREST_SQL = `
CREATE OR REPLACE TABLE nearest (
  mesh_code UINTEGER, site_idx USMALLINT, time_sec USMALLINT, distance_km FLOAT
)`;

const FILE_NAME = /^[a-z0-9_]+\.parquet$/;

/** 登録したファイルから表を作る文。表の名前とファイルの名前は、コードに書いた値と目録の検査を通った値だけを渡す */
export const createTableSql = (
  table: "mesh" | "mesh_pop" | "nearest" | "facilities",
  file: string,
): string => {
  if (!FILE_NAME.test(file)) {
    throw new Error(`ファイルの名前が違う: ${file}`);
  }
  return `CREATE OR REPLACE TABLE ${table} AS SELECT * FROM read_parquet('${file}')`;
};
