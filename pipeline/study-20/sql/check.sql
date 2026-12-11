-- 生成物の検査。条件を満たさない行があれば、error() で止める。

CREATE MACRO must(ok, message) AS CASE WHEN ok THEN 'ok: ' || message ELSE error('検査に失敗：' || message) END;
CREATE MACRO out_file(name) AS getvariable('out_dir') || '/' || name;

CREATE VIEW facilities AS FROM read_parquet(out_file('facilities_fire.parquet'));
CREATE VIEW sites AS FROM read_parquet(out_file('sites_fire.parquet'));
CREATE VIEW links AS FROM read_parquet(out_file('links_fire_1km.parquet'));
CREATE VIEW nearest AS FROM read_parquet(out_file('nearest_fire_1km.parquet'));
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
-- 同じ拠点の施設は、どのメッシュへの時間も同じである（まとめてよいことの確かめ）
SELECT must((SELECT count(*) = 0 FROM (
               SELECT l.mesh_code, f.site_idx FROM links l JOIN facilities f USING (facility_idx)
               GROUP BY 1, 2 HAVING min(l.time_sec) <> max(l.time_sec)
             )),
            '同じ拠点の施設は、どのメッシュへの時間も同じである');
SELECT must((SELECT count(*) = count(DISTINCT mesh_code) FROM mesh_1km), '1km のメッシュコードに重複がない');
SELECT must((SELECT count(*) = count(DISTINCT mesh_code) FROM mesh_500m), '500m のメッシュコードに重複がない');
SELECT must((SELECT min(mesh_code) >= 10000000 AND max(mesh_code) <= 99999999 FROM mesh_1km), '1km のメッシュコードは8桁');
SELECT must((SELECT min(mesh_code) >= 100000000 AND max(mesh_code) <= 999999999 FROM mesh_500m), '500m のメッシュコードは9桁');
SELECT must((SELECT count(*) = 0 FROM links WHERE time_sec IS NULL OR time_sec <= 0 OR distance_km IS NULL),
            'リンクの時間と距離に欠けがなく、時間は正');
SELECT must((SELECT count(*) = (SELECT count(*) FROM mesh_1km) * (SELECT count(*) FROM facilities) FROM links),
            'リンクは、メッシュと施設のすべての組を持つ');
SELECT must((SELECT count(*) = count(DISTINCT (mesh_code, facility_idx)) FROM links),
            'リンクのメッシュと施設の組に重複がない');
SELECT must((SELECT count(*) = count(DISTINCT (mesh_code, "year")) FROM pop_1km)
            AND (SELECT count(*) = count(DISTINCT (mesh_code, "year")) FROM pop_500m),
            '人口のメッシュと年の組に重複がない');
SELECT must((SELECT count(DISTINCT "year") = 11 AND min("year") = 2020 AND max("year") = 2070 FROM pop_1km)
            AND (SELECT count(DISTINCT "year") = 11 AND min("year") = 2020 AND max("year") = 2070 FROM pop_500m),
            '人口の年は、2020 年から 2070 年までの 11 である');
SELECT must((SELECT count(*) = 0 FROM pop_1km p ANTI JOIN mesh_1km m USING (mesh_code))
            AND (SELECT count(*) = 0 FROM pop_500m p ANTI JOIN mesh_500m m USING (mesh_code)),
            '人口のメッシュは、メッシュの表にある');
SELECT must((SELECT count(*) = 0 FROM (SELECT mesh_code FROM links GROUP BY 1 HAVING count(*) FILTER ("rank" = 1) <> 1)),
            'どのメッシュにも、順位 1 の行がちょうど1つある');
SELECT must((SELECT count(*) = 0 FROM (
               SELECT mesh_code, min(time_sec) AS t, min(time_sec) FILTER ("rank" = 1) AS t1 FROM links GROUP BY 1
             ) WHERE t <> t1),
            '順位 1 の行の時間は、そのメッシュの最小の時間である');
SELECT must((SELECT count(*) = (SELECT count(*) FROM mesh_1km) AND count(*) = count(DISTINCT mesh_code) FROM nearest),
            '順位 1 だけの表は、メッシュごとにちょうど1行ある');
SELECT must((SELECT count(*) = (SELECT count(*) FROM nearest)
             FROM nearest n
             JOIN links l ON l.mesh_code = n.mesh_code AND l."rank" = 1
             JOIN facilities f ON f.facility_idx = l.facility_idx
             WHERE f.site_idx = n.site_idx AND l.time_sec = n.time_sec AND l.distance_km = n.distance_km),
            '順位 1 だけの表は、リンクの順位 1 の行の施設を、拠点に替えたものである');
SELECT must((SELECT count(*) = 0 FROM links l ANTI JOIN mesh_1km m USING (mesh_code)), 'リンクのメッシュは、メッシュの表にある');
SELECT must((SELECT count(*) = 0 FROM links l ANTI JOIN facilities f USING (facility_idx)), 'リンクの施設は、施設の表にある');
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
UNION ALL SELECT 'links', count(*) FROM links
UNION ALL SELECT 'mesh_1km', count(*) FROM mesh_1km
UNION ALL SELECT 'mesh_500m', count(*) FROM mesh_500m
UNION ALL SELECT 'pop_1km', count(*) FROM pop_1km
UNION ALL SELECT 'pop_500m', count(*) FROM pop_500m;
SELECT "year", round(sum(ptn))::BIGINT AS population_1km FROM pop_1km GROUP BY 1 ORDER BY 1;
