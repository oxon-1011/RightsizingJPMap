-- 消防の施設からメッシュへの到達時間。施設は bq_facilities_fire.sql と同じ連番で持つ。
-- known_links_table は、大きさによらず 1km のリンクテーブルを渡す。施設の集合と連番を、施設の表と揃えるためである。
WITH f AS (
  SELECT
    ROW_NUMBER() OVER (ORDER BY hq_id, facility_kind, station_name) - 1 AS facility_idx,
    TO_HEX(SHA256(TO_JSON_STRING(STRUCT(facility_kind, hq_id, station_name)))) AS facility_id
  FROM `{{fire_station_table}}`
  WHERE lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180
    AND TO_HEX(SHA256(TO_JSON_STRING(STRUCT(facility_kind, hq_id, station_name)))) IN (
      SELECT facility_id FROM `{{known_links_table}}`
    )
)
SELECT
  CAST(mesh_code AS INT64) AS mesh_code,
  facility_idx,
  CAST(ROUND(travel_time_sec) AS INT64) AS time_sec,
  ROUND(distance_km, 3) AS distance_km,
  rank
FROM `{{links_table}}`
JOIN f USING (facility_id)
WHERE direction = "facility_to_mesh"
ORDER BY mesh_code, rank
