-- 書き出した CSV を、列の型を小さくした Parquet（zstd）にする。
-- メッシュコードは 32 ビットの整数、施設は 0 からの連番、時間は秒の整数で持つ。
-- 施設と拠点の番号、順位は 16 ビットにする。施設が 256 を超える都道府県でも、あふれないようにするためである。

-- site_idx は、同じ座標の施設をまとめた「拠点」の番号である（0 からの連番）。
-- 消防本部と消防署が同じ建物にある組は、座標が同じで、どのメッシュへの時間も同じになる。
-- 施設のまま最寄りを決めると、どちらが順位 1 になるかが偶然で決まるので、ページは拠点を単位にする。
COPY (
  WITH f AS (
    SELECT facility_idx::USMALLINT AS facility_idx, facility_id, facility_kind, hq_id, hq_name, station_name,
           lat::DOUBLE AS lat, lon::DOUBLE AS lon,
           ambulance_count::UTINYINT AS ambulance_count, ambulance_status,
           ambulance_as_of_date::DATE AS ambulance_as_of_date
    FROM read_csv(getvariable('raw_dir') || '/facilities_fire.csv', header = true, all_varchar = true)
  ),
  first_at AS (
    SELECT *, min(facility_idx) OVER (PARTITION BY lat, lon) AS first_idx FROM f
  )
  SELECT facility_idx,
         (dense_rank() OVER (ORDER BY first_idx) - 1)::USMALLINT AS site_idx,
         * EXCLUDE (facility_idx, first_idx)
  FROM first_at
  ORDER BY 1
) TO (getvariable('out_dir') || '/facilities_fire.parquet') (FORMAT parquet, COMPRESSION zstd);

-- 拠点の表。ページが読む。種別と署の名前は、消防本部でない施設のものにする（消防本部だけの拠点は、消防本部のもの）。
-- 救急車の台数は、拠点の施設の合計である。台数の分からない施設が1つでもあれば、分からないままにする。
COPY (
  SELECT site_idx,
         arg_min(facility_kind, facility_kind = 'hq') AS facility_kind,
         any_value(hq_name) AS hq_name,
         arg_min(station_name, facility_kind = 'hq') AS station_name,
         (count(*) > 1 AND bool_or(facility_kind = 'hq')) AS with_hq,
         any_value(lat) AS lat, any_value(lon) AS lon,
         CASE WHEN count(ambulance_count) = count(*) THEN sum(ambulance_count)::UTINYINT END AS ambulance_count,
         max(ambulance_as_of_date) AS ambulance_as_of_date,
         list(facility_id ORDER BY facility_idx) AS facility_ids
  FROM read_parquet(getvariable('out_dir') || '/facilities_fire.parquet')
  GROUP BY site_idx
  ORDER BY 1
) TO (getvariable('out_dir') || '/sites_fire.parquet') (FORMAT parquet, COMPRESSION zstd);

COPY (
  SELECT mesh_code::UINTEGER AS mesh_code, facility_idx::USMALLINT AS facility_idx,
         time_sec::USMALLINT AS time_sec, distance_km::FLOAT AS distance_km, "rank"::USMALLINT AS "rank"
  FROM read_csv(getvariable('raw_dir') || '/links_fire_1km.csv', header = true, all_varchar = true)
  ORDER BY 1, 5
) TO (getvariable('out_dir') || '/links_fire_1km.parquet') (FORMAT parquet, COMPRESSION zstd);

-- ページが読むのは、順位 1 の行だけの表である（D36）。施設の番号を、拠点の番号に替える。
-- 全部の順位の表は、施設を単位にしたまま、ほかの使い道のために Release に置く
COPY (
  SELECT l.mesh_code, f.site_idx, l.time_sec, l.distance_km
  FROM read_parquet(getvariable('out_dir') || '/links_fire_1km.parquet') l
  JOIN read_parquet(getvariable('out_dir') || '/facilities_fire.parquet') f USING (facility_idx)
  WHERE l."rank" = 1
  ORDER BY 1
) TO (getvariable('out_dir') || '/nearest_fire_1km.parquet') (FORMAT parquet, COMPRESSION zstd);

CREATE MACRO mesh_csv(size) AS TABLE
  SELECT mesh_code::UINTEGER AS mesh_code, lon::DOUBLE AS lon, lat::DOUBLE AS lat, lg_code5,
         pref_count::UTINYINT AS pref_count
  FROM read_csv(getvariable('raw_dir') || '/mesh_' || size || '.csv', header = true, all_varchar = true)
  ORDER BY 1;

CREATE MACRO mesh_pop_csv(size) AS TABLE
  SELECT mesh_code::UINTEGER AS mesh_code, "year"::USMALLINT AS "year",
         ptn::FLOAT AS ptn, pt00::FLOAT AS pt00, pta::FLOAT AS pta, ptb::FLOAT AS ptb,
         ptc::FLOAT AS ptc, ptd::FLOAT AS ptd, masked::BOOLEAN AS masked
  FROM read_csv(getvariable('raw_dir') || '/mesh_pop_' || size || '.csv', header = true, all_varchar = true)
  ORDER BY 1, 2;

COPY (FROM mesh_csv('1km')) TO (getvariable('out_dir') || '/mesh_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM mesh_csv('500m')) TO (getvariable('out_dir') || '/mesh_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM mesh_pop_csv('1km')) TO (getvariable('out_dir') || '/mesh_pop_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM mesh_pop_csv('500m')) TO (getvariable('out_dir') || '/mesh_pop_500m.parquet') (FORMAT parquet, COMPRESSION zstd);

-- 何が入っているかを、ページが読める形で残す。links は、メッシュの大きさと施設の種類の組ごとに、あるものだけを書く
COPY (
  SELECT
    getvariable('exported_at') AS exported_at,
    20 AS pref_code,
    [
      {mesh_size: '1km', facility_kind: 'fire', file: 'links_fire_1km.parquet',
       nearest_file: 'nearest_fire_1km.parquet',
       road_network: 'OpenStreetMap', direction: 'facility_to_mesh',
       rows: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/links_fire_1km.parquet'))}
    ] AS links,
    [
      {facility_kind: 'fire', file: 'facilities_fire.parquet', site_file: 'sites_fire.parquet',
       rows: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/facilities_fire.parquet')),
       sites: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/sites_fire.parquet'))}
    ] AS facilities,
    [
      {mesh_size: '1km', mesh_file: 'mesh_1km.parquet', pop_file: 'mesh_pop_1km.parquet',
       rows: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/mesh_1km.parquet'))},
      {mesh_size: '500m', mesh_file: 'mesh_500m.parquet', pop_file: 'mesh_pop_500m.parquet',
       rows: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/mesh_500m.parquet'))}
    ] AS meshes
) TO (getvariable('out_dir') || '/manifest.json') (FORMAT json, ARRAY false);
