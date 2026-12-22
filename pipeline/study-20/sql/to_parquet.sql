-- 書き出した CSV を、列の型を小さくした Parquet（zstd）にする。
-- リンクテーブルのある組は、消防と病院の、1km と 500m である。組を変えるときは、export.sh の LINK_SETS も変える。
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

-- 病院の表。診療所と歯科診療所は入れない。病院は座標がどれも違うので、拠点にまとめない（site_idx は facility_idx と同じ）。
-- ページは、この表を拠点の表として読む。
COPY (
  SELECT facility_idx::USMALLINT AS facility_idx, facility_idx::USMALLINT AS site_idx, facility_id, facility_name,
         lg_code5, address, lat::DOUBLE AS lat, lon::DOUBLE AS lon,
         bed_total::USMALLINT AS bed_total, as_of_date::DATE AS as_of_date,
         -- 対応する傷病の一覧。どれにも対応しない病院は、空の一覧にする
         CASE WHEN coalesce(conditions, '') = '' THEN []::VARCHAR[] ELSE string_split(conditions, ' ') END AS conditions
  FROM read_csv(getvariable('raw_dir') || '/facilities_medical.csv', header = true, all_varchar = true)
  ORDER BY 1
) TO (getvariable('out_dir') || '/facilities_medical.parquet') (FORMAT parquet, COMPRESSION zstd);

CREATE MACRO links_csv(kind, size) AS TABLE
  SELECT mesh_code::UINTEGER AS mesh_code, facility_idx::USMALLINT AS facility_idx,
         time_sec::USMALLINT AS time_sec, distance_km::FLOAT AS distance_km, "rank"::USMALLINT AS "rank"
  FROM read_csv(getvariable('raw_dir') || '/links_' || kind || '_' || size || '.csv', header = true, all_varchar = true)
  ORDER BY 1, 5;

-- ページが読むのは、順位 1 の行だけの表である（D36）。施設の番号を、拠点の番号に替える。
-- 全部の順位の表は、施設を単位にしたまま、ほかの使い道のために Release に置く
CREATE MACRO nearest_of(kind, size) AS TABLE
  SELECT l.mesh_code, f.site_idx, l.time_sec, l.distance_km
  FROM read_parquet(getvariable('out_dir') || '/links_' || kind || '_' || size || '.parquet') l
  JOIN read_parquet(getvariable('out_dir') || '/facilities_' || kind || '.parquet') f USING (facility_idx)
  WHERE l."rank" = 1
  ORDER BY 1;

COPY (FROM links_csv('fire', '1km')) TO (getvariable('out_dir') || '/links_fire_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM links_csv('fire', '500m')) TO (getvariable('out_dir') || '/links_fire_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM links_csv('medical', '1km')) TO (getvariable('out_dir') || '/links_medical_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM links_csv('medical', '500m')) TO (getvariable('out_dir') || '/links_medical_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_of('fire', '1km')) TO (getvariable('out_dir') || '/nearest_fire_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_of('fire', '500m')) TO (getvariable('out_dir') || '/nearest_fire_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_of('medical', '1km')) TO (getvariable('out_dir') || '/nearest_medical_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_of('medical', '500m')) TO (getvariable('out_dir') || '/nearest_medical_500m.parquet') (FORMAT parquet, COMPRESSION zstd);

-- 傷病ごとの最寄りの病院。その傷病に対応する病院のうち、順位がいちばん小さい（いちばん近い）ものを取る
CREATE MACRO nearest_for(condition, size) AS TABLE
  SELECT l.mesh_code, arg_min(f.site_idx, l."rank") AS site_idx,
         arg_min(l.time_sec, l."rank") AS time_sec, arg_min(l.distance_km, l."rank") AS distance_km
  FROM read_parquet(getvariable('out_dir') || '/links_medical_' || size || '.parquet') l
  JOIN read_parquet(getvariable('out_dir') || '/facilities_medical.parquet') f USING (facility_idx)
  WHERE list_contains(f.conditions, condition)
  GROUP BY 1
  ORDER BY 1;

COPY (FROM nearest_for('severe', '1km')) TO (getvariable('out_dir') || '/nearest_medical_severe_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('severe', '500m')) TO (getvariable('out_dir') || '/nearest_medical_severe_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('stroke', '1km')) TO (getvariable('out_dir') || '/nearest_medical_stroke_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('stroke', '500m')) TO (getvariable('out_dir') || '/nearest_medical_stroke_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('myocardial_infarction', '1km')) TO (getvariable('out_dir') || '/nearest_medical_myocardial_infarction_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('myocardial_infarction', '500m')) TO (getvariable('out_dir') || '/nearest_medical_myocardial_infarction_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('aortic_dissection', '1km')) TO (getvariable('out_dir') || '/nearest_medical_aortic_dissection_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('aortic_dissection', '500m')) TO (getvariable('out_dir') || '/nearest_medical_aortic_dissection_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('perinatal', '1km')) TO (getvariable('out_dir') || '/nearest_medical_perinatal_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('perinatal', '500m')) TO (getvariable('out_dir') || '/nearest_medical_perinatal_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('child', '1km')) TO (getvariable('out_dir') || '/nearest_medical_child_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM nearest_for('child', '500m')) TO (getvariable('out_dir') || '/nearest_medical_child_500m.parquet') (FORMAT parquet, COMPRESSION zstd);

CREATE MACRO mesh_csv(size) AS TABLE
  SELECT mesh_code::UINTEGER AS mesh_code, lon::DOUBLE AS lon, lat::DOUBLE AS lat, lg_code5,
         pref_count::UTINYINT AS pref_count
  FROM read_csv(getvariable('raw_dir') || '/mesh_' || size || '.csv', header = true, all_varchar = true)
  ORDER BY 1;

-- 年齢の区分ごとの搬送率（全国、1年）を、5 歳階級の率に直す。区分をまたぐ階級は、全国の各歳別の人口で重み付けする（README.md の「マスタ」）
CREATE TABLE class_rate AS
  SELECT lower(m.age_class) AS age_class,
         sum(m.population_thousand * r.transported / (r.population_thousand * 1000.0)) / sum(m.population_thousand) AS rate
  FROM read_csv(getvariable('master_dir') || '/age_class_map.csv', header = true) m
  JOIN read_csv(getvariable('master_dir') || '/ems_transport_rate.csv', header = true) r USING (age_group)
  GROUP BY 1;

CREATE MACRO demand_csv(size) AS TABLE
  SELECT mesh_code::UINTEGER AS mesh_code, "year"::USMALLINT AS "year", sum(value::DOUBLE * rate)::FLOAT AS demand
  FROM (UNPIVOT (FROM read_csv(getvariable('raw_dir') || '/mesh_pop_' || size || '.csv', header = true, all_varchar = true))
        ON COLUMNS('^pt[0-9][0-9]$') INTO NAME age_class VALUE value)
  JOIN class_rate USING (age_class)
  WHERE NOT masked::BOOLEAN
  GROUP BY 1, 2;

-- demand は、1年の推計搬送人員である。秘匿の印のある行と、年齢の区分のない 2020 年は、値なしにする
CREATE MACRO mesh_pop_csv(size) AS TABLE
  SELECT p.mesh_code::UINTEGER AS mesh_code, p."year"::USMALLINT AS "year",
         ptn::FLOAT AS ptn, pt00::FLOAT AS pt00, pta::FLOAT AS pta, ptb::FLOAT AS ptb,
         ptc::FLOAT AS ptc, ptd::FLOAT AS ptd, masked::BOOLEAN AS masked, d.demand
  FROM read_csv(getvariable('raw_dir') || '/mesh_pop_' || size || '.csv', header = true, all_varchar = true) p
  LEFT JOIN demand_csv(size) d ON d.mesh_code = p.mesh_code::UINTEGER AND d."year" = p."year"::USMALLINT
  ORDER BY 1, 2;

COPY (FROM mesh_csv('1km')) TO (getvariable('out_dir') || '/mesh_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM mesh_csv('500m')) TO (getvariable('out_dir') || '/mesh_500m.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM mesh_pop_csv('1km')) TO (getvariable('out_dir') || '/mesh_pop_1km.parquet') (FORMAT parquet, COMPRESSION zstd);
COPY (FROM mesh_pop_csv('500m')) TO (getvariable('out_dir') || '/mesh_pop_500m.parquet') (FORMAT parquet, COMPRESSION zstd);

-- 市町村と二次医療圏の対応表。ページは、これと市町村の形（ベースデータ）から、圏域の境界を作る
COPY (FROM read_csv(getvariable('master_dir') || '/secondary_medical_area.csv', header = true, all_varchar = true) ORDER BY lg_code5)
  TO (getvariable('out_dir') || '/secondary_medical_area.csv') (FORMAT csv, HEADER);

-- 何が入っているかを、ページが読める形で残す。links は、メッシュの大きさと施設の種類の組ごとに、あるものだけを書く。
-- direction は、時間を計算した向きである（消防は施設からメッシュへ、病院はメッシュから施設へ）
CREATE MACRO link_entry(kind, size, direction) AS {
  mesh_size: size, facility_kind: kind,
  file: 'links_' || kind || '_' || size || '.parquet',
  nearest_file: 'nearest_' || kind || '_' || size || '.parquet',
  road_network: 'OpenStreetMap', direction: direction,
  "rows": (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/links_' || kind || '_' || size || '.parquet'))
};

CREATE MACRO condition_entry(name, size) AS {
  condition: name, mesh_size: size, nearest_file: 'nearest_medical_' || name || '_' || size || '.parquet'
};

COPY (
  SELECT
    getvariable('exported_at') AS exported_at,
    20 AS pref_code,
    [
      link_entry('fire', '1km', 'facility_to_mesh'),
      link_entry('fire', '500m', 'facility_to_mesh'),
      link_entry('medical', '1km', 'mesh_to_facility'),
      link_entry('medical', '500m', 'mesh_to_facility')
    ] AS links,
    [
      condition_entry('severe', '1km'),
      condition_entry('severe', '500m'),
      condition_entry('stroke', '1km'),
      condition_entry('stroke', '500m'),
      condition_entry('myocardial_infarction', '1km'),
      condition_entry('myocardial_infarction', '500m'),
      condition_entry('aortic_dissection', '1km'),
      condition_entry('aortic_dissection', '500m'),
      condition_entry('perinatal', '1km'),
      condition_entry('perinatal', '500m'),
      condition_entry('child', '1km'),
      condition_entry('child', '500m')
    ] AS conditions,
    'secondary_medical_area.csv' AS medical_area_file,
    [
      {facility_kind: 'fire', file: 'facilities_fire.parquet', site_file: 'sites_fire.parquet',
       "rows": (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/facilities_fire.parquet')),
       sites: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/sites_fire.parquet'))},
      {facility_kind: 'medical', file: 'facilities_medical.parquet', site_file: 'facilities_medical.parquet',
       "rows": (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/facilities_medical.parquet')),
       sites: (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/facilities_medical.parquet'))}
    ] AS facilities,
    [
      {mesh_size: '1km', mesh_file: 'mesh_1km.parquet', pop_file: 'mesh_pop_1km.parquet',
       "rows": (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/mesh_1km.parquet'))},
      {mesh_size: '500m', mesh_file: 'mesh_500m.parquet', pop_file: 'mesh_pop_500m.parquet',
       "rows": (SELECT count(*) FROM read_parquet(getvariable('out_dir') || '/mesh_500m.parquet'))}
    ] AS meshes
) TO (getvariable('out_dir') || '/manifest.json') (FORMAT json, ARRAY false);
