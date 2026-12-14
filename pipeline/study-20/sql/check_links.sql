-- リンクテーブルと、順位 1 だけの表の検査。施設の種類（kind）とメッシュの大きさ（size）の組ごとに流す。
-- 条件を満たさない行があれば、error() で止める。

CREATE MACRO must(ok, message) AS CASE WHEN ok THEN 'ok: ' || message ELSE error('検査に失敗：' || message) END;
CREATE MACRO out_file(name) AS getvariable('out_dir') || '/' || name;

CREATE VIEW facilities AS FROM read_parquet(out_file('facilities_' || getvariable('kind') || '.parquet'));
CREATE VIEW links AS FROM read_parquet(out_file('links_' || getvariable('kind') || '_' || getvariable('size') || '.parquet'));
CREATE VIEW nearest AS FROM read_parquet(out_file('nearest_' || getvariable('kind') || '_' || getvariable('size') || '.parquet'));
CREATE VIEW mesh AS FROM read_parquet(out_file('mesh_' || getvariable('size') || '.parquet'));

-- 時間が 0 の組はありうる（施設がメッシュの中心のすぐそばにあり、同じ道路の点に寄せられたとき）
SELECT must((SELECT count(*) = 0 FROM links WHERE time_sec IS NULL OR distance_km IS NULL OR distance_km < 0),
            'リンクの時間と距離に欠けがなく、距離は負でない');
SELECT must((SELECT count(*) FILTER (time_sec = 0) < 0.0001 * count(*) FROM links),
            '時間が 0 の組は、1 万組に 1 つより少ない');
SELECT must((SELECT count(*) = 0 FROM links l ANTI JOIN mesh m USING (mesh_code)), 'リンクのメッシュは、メッシュの表にある');
SELECT must((SELECT count(*) = 0 FROM links l ANTI JOIN facilities f USING (facility_idx)), 'リンクの施設は、施設の表にある');
SELECT must((SELECT count(*) = count(DISTINCT (mesh_code, facility_idx)) FROM links),
            'リンクのメッシュと施設の組に重複がない');
SELECT must((SELECT count(*) = 0 FROM (SELECT mesh_code FROM links GROUP BY 1
                                       HAVING count(*) <> (SELECT count(*) FROM facilities))),
            'リンクのあるメッシュは、すべての施設との組を持つ');
-- 経路を計算できなかったメッシュは、リンクを持たない。ページは、そのメッシュの時間を値なしにする。
-- 書き出しの失敗を見逃さないよう、割合に上限を置く
SELECT must((SELECT count(*) FROM mesh m ANTI JOIN links l USING (mesh_code)) < 0.01 * (SELECT count(*) FROM mesh),
            'リンクのないメッシュは、メッシュの 1% より少ない');
SELECT must((SELECT count(*) = 0 FROM (SELECT mesh_code FROM links GROUP BY 1 HAVING count(*) FILTER ("rank" = 1) <> 1)),
            'リンクのあるメッシュには、順位 1 の行がちょうど1つある');
SELECT must((SELECT count(*) = 0 FROM (
               SELECT mesh_code, min(time_sec) AS t, min(time_sec) FILTER ("rank" = 1) AS t1 FROM links GROUP BY 1
             ) WHERE t <> t1),
            '順位 1 の行の時間は、そのメッシュの最小の時間である');
-- 同じ拠点の施設は、どのメッシュへの時間も同じである（まとめてよいことの確かめ）
SELECT must((SELECT count(*) = 0 FROM (
               SELECT l.mesh_code, f.site_idx FROM links l JOIN facilities f USING (facility_idx)
               GROUP BY 1, 2 HAVING min(l.time_sec) <> max(l.time_sec)
             )),
            '同じ拠点の施設は、どのメッシュへの時間も同じである');
SELECT must((SELECT count(*) = (SELECT count(DISTINCT mesh_code) FROM links) AND count(*) = count(DISTINCT mesh_code) FROM nearest),
            '順位 1 だけの表は、リンクのあるメッシュごとにちょうど1行ある');
SELECT must((SELECT count(*) = (SELECT count(*) FROM nearest)
             FROM nearest n
             JOIN links l ON l.mesh_code = n.mesh_code AND l."rank" = 1
             JOIN facilities f ON f.facility_idx = l.facility_idx
             WHERE f.site_idx = n.site_idx AND l.time_sec = n.time_sec AND l.distance_km = n.distance_km),
            '順位 1 だけの表は、リンクの順位 1 の行の施設を、拠点に替えたものである');

SELECT getvariable('kind') AS kind, getvariable('size') AS size,
       (SELECT count(*) FROM links) AS links,
       (SELECT count(*) FROM nearest) AS nearest,
       (SELECT count(*) FROM mesh m ANTI JOIN links l USING (mesh_code)) AS meshes_without_links,
       (SELECT round(median(time_sec) / 60, 1) FROM nearest) AS median_min,
       (SELECT round(max(time_sec) / 60, 1) FROM nearest) AS max_min;
