-- 生成物の検査。条件を満たさない行があれば、error() で止める。
-- リンクテーブルと最寄りの表は、組ごとに check_links.sql で検査する。

CREATE MACRO must(ok, message) AS CASE WHEN ok THEN 'ok: ' || message ELSE error('検査に失敗：' || message) END;
CREATE MACRO out_file(name) AS getvariable('out_dir') || '/' || name;

CREATE VIEW facilities AS FROM read_parquet(out_file('facilities_fire.parquet'));
CREATE VIEW sites AS FROM read_parquet(out_file('sites_fire.parquet'));
CREATE VIEW hospitals AS FROM read_parquet(out_file('facilities_medical.parquet'));
CREATE VIEW mesh_1km AS FROM read_parquet(out_file('mesh_1km.parquet'));
CREATE VIEW mesh_500m AS FROM read_parquet(out_file('mesh_500m.parquet'));
CREATE VIEW pop_1km AS FROM read_parquet(out_file('mesh_pop_1km.parquet'));
CREATE VIEW pop_500m AS FROM read_parquet(out_file('mesh_pop_500m.parquet'));

SELECT must((SELECT count(*) = count(DISTINCT facility_idx) AND min(facility_idx) = 0
                    AND max(facility_idx) = count(*) - 1 FROM facilities),
            '施設の番号は 0 からの連番で、重複がない');
SELECT must((SELECT count(*) = 0 FROM facilities WHERE lat IS NULL OR lon IS NULL OR hq_name IS NULL),
            '施設に座標と消防本部の名前がある');
-- 消防本部（hq）は、署の名前を持たない。ほかの種別は持つ
SELECT must((SELECT count(*) = 0 FROM facilities WHERE (station_name IS NULL) <> (facility_kind = 'hq')),
            '署の名前がないのは、種別が hq の施設だけである');
SELECT must((SELECT count(*) = 0 FROM facilities
             WHERE facility_kind NOT IN ('hq', 'fire_station', 'branch', 'sub_office')),
            '施設の種別は、hq、fire_station、branch、sub_office のどれかである');
SELECT must((SELECT count(*) = 0 FROM facilities WHERE (ambulance_count IS NULL) <> (ambulance_status = 'unknown')),
            '救急車の台数がないのは、状態が unknown の施設だけである');
-- 拠点は、同じ座標の施設をまとめたもの。座標が違えば別の拠点で、拠点の中に消防本部でない施設は1つまで
SELECT must((SELECT count(*) = count(DISTINCT site_idx) AND min(site_idx) = 0
                    AND max(site_idx) = count(*) - 1 FROM sites),
            '拠点の番号は 0 からの連番で、重複がない');
SELECT must((SELECT count(DISTINCT (lat, lon)) = (SELECT count(*) FROM sites) FROM facilities)
            AND (SELECT count(*) = 0 FROM (SELECT site_idx FROM facilities GROUP BY 1 HAVING count(DISTINCT (lat, lon)) <> 1)),
            '拠点は、座標ごとにちょうど1つある');
SELECT must((SELECT count(*) = 0 FROM (
               SELECT site_idx FROM facilities GROUP BY 1
               HAVING count(*) FILTER (facility_kind <> 'hq') > 1 OR count(DISTINCT hq_name) <> 1
             )),
            '拠点の中に、消防本部でない施設は1つまでで、消防本部の名前は1つである');
SELECT must((SELECT count(*) = 0 FROM sites s JOIN (
               SELECT site_idx,
                      CASE WHEN count(ambulance_count) = count(*) THEN sum(ambulance_count) END AS expected
               FROM facilities GROUP BY 1
             ) f USING (site_idx)
             WHERE s.ambulance_count IS DISTINCT FROM f.expected),
            '拠点の救急車の台数は、拠点ごとに、施設の合計と一致する（分からない施設があれば、分からない）');
SELECT must((SELECT count(*) = 0 FROM sites WHERE (station_name IS NULL) <> (facility_kind = 'hq')),
            '署の名前がない拠点は、消防本部だけの拠点である');
-- 病院。座標がどれも違うので、拠点にまとめない（site_idx は facility_idx と同じ）
SELECT must((SELECT count(*) = count(DISTINCT facility_idx) AND min(facility_idx) = 0
                    AND max(facility_idx) = count(*) - 1 AND count(*) FILTER (site_idx <> facility_idx) = 0 FROM hospitals),
            '病院の番号は 0 からの連番で、重複がなく、拠点の番号と同じである');
SELECT must((SELECT count(*) = 0 FROM hospitals WHERE lat IS NULL OR lon IS NULL OR facility_name IS NULL OR as_of_date IS NULL),
            '病院に座標、名前、基準日がある');
SELECT must((SELECT count(*) = count(DISTINCT (lat, lon)) AND count(*) = count(DISTINCT facility_id) FROM hospitals),
            '病院の座標と ID に重複がない');
SELECT must((SELECT count(*) = count(DISTINCT mesh_code) FROM mesh_1km), '1km のメッシュコードに重複がない');
SELECT must((SELECT count(*) = count(DISTINCT mesh_code) FROM mesh_500m), '500m のメッシュコードに重複がない');
SELECT must((SELECT min(mesh_code) >= 10000000 AND max(mesh_code) <= 99999999 FROM mesh_1km), '1km のメッシュコードは8桁');
SELECT must((SELECT min(mesh_code) >= 100000000 AND max(mesh_code) <= 999999999 FROM mesh_500m), '500m のメッシュコードは9桁');
SELECT must((SELECT count(*) = count(DISTINCT (mesh_code, "year")) FROM pop_1km)
            AND (SELECT count(*) = count(DISTINCT (mesh_code, "year")) FROM pop_500m),
            '人口のメッシュと年の組に重複がない');
SELECT must((SELECT count(DISTINCT "year") = 11 AND min("year") = 2020 AND max("year") = 2070 FROM pop_1km)
            AND (SELECT count(DISTINCT "year") = 11 AND min("year") = 2020 AND max("year") = 2070 FROM pop_500m),
            '人口の年は、2020 年から 2070 年までの 11 である');
SELECT must((SELECT count(*) = 0 FROM pop_1km p ANTI JOIN mesh_1km m USING (mesh_code))
            AND (SELECT count(*) = 0 FROM pop_500m p ANTI JOIN mesh_500m m USING (mesh_code)),
            '人口のメッシュは、メッシュの表にある');
SELECT must((SELECT count(*) = 0 FROM (SELECT mesh_code FROM pop_1km GROUP BY 1 HAVING count(*) <> 11)),
            '1km の人口は、メッシュごとに 11 の年がある');
SELECT must((SELECT count(*) = 0 FROM (SELECT mesh_code FROM pop_500m GROUP BY 1 HAVING count(*) <> 11)),
            '500m の人口は、メッシュごとに 11 の年がある');
SELECT must((SELECT count(*) = 0 FROM pop_1km p ANTI JOIN mesh_1km m USING (mesh_code)), '1km の人口のメッシュは、メッシュの表にある');
SELECT must((SELECT count(*) = 0 FROM pop_500m p ANTI JOIN mesh_500m m USING (mesh_code)), '500m の人口のメッシュは、メッシュの表にある');
SELECT must((SELECT count(*) = 0 FROM pop_1km WHERE ptn IS NULL OR ptn < 0), '1km の人口の総数に欠けがなく、負でない');
SELECT must((SELECT count(*) = 0 FROM pop_500m WHERE ptn IS NULL OR ptn < 0), '500m の人口の総数に欠けがなく、負でない');
-- 秘匿記号のないメッシュでは、年齢の区分の合計（PT00）が総数（PTN）と一致する（docs/design/base-data.md）。
-- 逆は成り立たない。合算で足し込まれた人数がごく小さいメッシュは、記号があっても差が 0.01 に届かない
SELECT must((SELECT count(*) = 0 FROM pop_1km WHERE "year" > 2020 AND NOT masked AND abs(pt00 - ptn) > 0.01),
            '1km で、秘匿の印のないメッシュは、年齢の区分の合計が総数と一致する');
SELECT must((SELECT count(*) = 0 FROM pop_500m WHERE "year" > 2020 AND NOT masked AND abs(pt00 - ptn) > 0.01),
            '500m で、秘匿の印のないメッシュは、年齢の区分の合計が総数と一致する');
SELECT must((SELECT count(*) = 0 FROM pop_1km WHERE "year" = 2020 AND (masked OR pt00 IS NOT NULL)),
            '2020 年は、年齢の区分と秘匿の印を持たない');
SELECT must((SELECT count(*) = 0 FROM pop_1km WHERE "year" > 2020 AND (pt00 IS NULL OR ptc IS NULL)),
            '2025 年からは、年齢の区分に欠けがない');
SELECT must((SELECT count(*) = 0 FROM pop_500m WHERE "year" > 2020 AND (pt00 IS NULL OR ptc IS NULL)),
            '500m も、2025 年からは年齢の区分に欠けがない');

SELECT 'facilities' AS name, count(*) AS n FROM facilities
UNION ALL SELECT 'sites', count(*) FROM sites
UNION ALL SELECT 'hospitals', count(*) FROM hospitals
UNION ALL SELECT 'mesh_1km', count(*) FROM mesh_1km
UNION ALL SELECT 'mesh_500m', count(*) FROM mesh_500m
UNION ALL SELECT 'pop_1km', count(*) FROM pop_1km
UNION ALL SELECT 'pop_500m', count(*) FROM pop_500m;
SELECT "year", round(sum(ptn))::BIGINT AS population_1km FROM pop_1km GROUP BY 1 ORDER BY 1;

-- マスタ（pipeline/study-20/master/）。もとの統計の合計と合うことを確かめる
CREATE VIEW ems_rate AS FROM read_csv(getvariable('master_dir') || '/ems_transport_rate.csv', header = true);
CREATE VIEW age_map AS FROM read_csv(getvariable('master_dir') || '/age_class_map.csv', header = true);
CREATE VIEW areas AS FROM read_csv(out_file('secondary_medical_area.csv'), header = true, all_varchar = true);
SELECT must((SELECT sum(transported) = 6769172 AND sum(population_thousand) = 123802 FROM ems_rate),
            '搬送率の表の合計は、全国の搬送人員（6,769,172 人）と総人口（123,802 千人）である');
SELECT must((SELECT count(DISTINCT age_class) = 20 AND min(age_class) = 'PT01' AND max(age_class) = 'PT20' FROM age_map),
            '年齢の対応は、5 歳階級の PT01 から PT20 までのすべてを持つ');
-- 各歳別の人口は千人の単位に丸めてあるので、足し上げると公表の合計と数千人ずれる
SELECT must((SELECT count(*) = 6 AND bool_and(abs(m.p - r.population_thousand) <= 5)
             FROM (SELECT age_group, sum(population_thousand) AS p FROM age_map GROUP BY 1) m
             FULL JOIN ems_rate r USING (age_group)),
            '年齢の対応の人口は、区分ごとに、搬送率の表の人口と丸めの差の範囲で合う');
-- 圏域ごとの市町村の数は、第3期信州保健医療総合計画の第6編の表2による
SELECT must((SELECT count(*) = 77 AND count(DISTINCT lg_code5) = 77 FROM areas), '二次医療圏の対応表に、77 の市町村が1回ずつある');
SELECT must((SELECT count(*) = 10 AND bool_and(a.n IS NOT DISTINCT FROM e.n)
             FROM (SELECT area, count(*) AS n FROM areas GROUP BY 1) a
             FULL JOIN (VALUES ('佐久', 11), ('上小', 4), ('諏訪', 6), ('上伊那', 8), ('飯伊', 14),
                               ('木曽', 6), ('松本', 8), ('大北', 5), ('長野', 9), ('北信', 6)) e(area, n) USING (area)),
            '二次医療圏は 10 で、市町村の数が計画の表と合う');

-- 推計搬送人員
SELECT must((SELECT count(*) = 0 FROM (FROM pop_1km UNION ALL FROM pop_500m)
             WHERE (demand IS NULL) <> (masked OR "year" = 2020) OR demand < 0 OR isnan(demand)),
            '推計搬送人員がないのは、秘匿の印のある行と 2020 年だけで、負の値はない');
-- 率は、いちばん低い区分（7〜17 歳）と高い区分（85 歳以上）の間に入る
SELECT must((SELECT count(*) = 0 FROM (FROM pop_1km UNION ALL FROM pop_500m)
             WHERE demand IS NOT NULL AND ptn > 0 AND demand / ptn NOT BETWEEN 0.0199 AND 0.2490),
            '推計搬送人員と人口の比は、年齢の区分の率の範囲に入る');

-- 傷病ごとの最寄りの病院
CREATE VIEW nearest_by_condition AS
  SELECT regexp_extract(filename, 'nearest_medical_([a-z_]+)_(1km|500m)[.]parquet$', 1) AS condition,
         regexp_extract(filename, 'nearest_medical_([a-z_]+)_(1km|500m)[.]parquet$', 2) AS size, *
  FROM read_parquet(out_file('nearest_medical_*_*.parquet'), filename = true);
CREATE VIEW nearest_any AS
  SELECT '1km' AS size, * FROM read_parquet(out_file('nearest_medical_1km.parquet'))
  UNION ALL SELECT '500m', * FROM read_parquet(out_file('nearest_medical_500m.parquet'));
SELECT must((SELECT count(DISTINCT (condition, size)) = 12 AND count(*) = count(DISTINCT (condition, size, mesh_code))
             FROM nearest_by_condition), '傷病ごとの最寄りの表は、6 つの傷病と 2 つの大きさの組にあり、メッシュに重複がない');
SELECT must((SELECT count(*) = 6 * (SELECT count(*) FROM nearest_any) FROM nearest_by_condition)
            AND (SELECT count(*) = 0 FROM nearest_by_condition c ANTI JOIN nearest_any a USING (size, mesh_code)),
            '傷病ごとの最寄りの表は、すべての病院での最寄りの表と同じメッシュを持つ');
SELECT must((SELECT count(*) = 0 FROM nearest_by_condition c JOIN nearest_any a USING (size, mesh_code)
             WHERE c.time_sec < a.time_sec), '傷病ごとの時間は、すべての病院での時間より短くならない');
SELECT must((SELECT count(*) = 0 FROM nearest_by_condition c LEFT JOIN hospitals h USING (site_idx)
             WHERE NOT coalesce(list_contains(h.conditions, c.condition), false)),
            '傷病ごとの最寄りの病院は、その傷病に対応する病院である');

SELECT condition, size, count(DISTINCT site_idx) AS nearest_hospitals, round(median(time_sec) / 60, 1) AS median_min,
       round(max(time_sec) / 60, 1) AS max_min
FROM nearest_by_condition GROUP BY 1, 2 ORDER BY 1, 2;
SELECT unnest(conditions) AS condition, count(*) AS hospitals FROM hospitals GROUP BY 1 ORDER BY 1;
SELECT "year", round(sum(demand))::BIGINT AS demand_1km,
       round(100 * sum(ptn) FILTER (masked) / sum(ptn), 2) AS masked_pop_pct
FROM pop_1km WHERE "year" > 2020 GROUP BY 1 ORDER BY 1;
