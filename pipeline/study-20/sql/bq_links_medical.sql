-- メッシュから病院への到達時間。施設は bq_facilities_medical.sql と同じ連番で持つ。
-- もとの表は、診療所と歯科診療所を含むすべての医療機関への時間を持つ。病院の行だけを残し、順位を病院の中で付け直す。
WITH f AS (
  SELECT
    ROW_NUMBER() OVER (ORDER BY mednavi_id) - 1 AS facility_idx,
    mednavi_id AS facility_id
  FROM `{{medi_facility_table}}`
  WHERE facility_category_code = "1" AND lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180
)
SELECT
  CAST(mesh_code AS INT64) AS mesh_code,
  facility_idx,
  CAST(ROUND(travel_time_sec) AS INT64) AS time_sec,
  ROUND(distance_km, 3) AS distance_km,
  ROW_NUMBER() OVER (PARTITION BY mesh_code ORDER BY rank) AS rank
FROM `{{links_table}}`
JOIN f USING (facility_id)
WHERE direction = "mesh_to_facility"
ORDER BY mesh_code, rank
