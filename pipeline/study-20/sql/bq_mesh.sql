-- 都道府県にかかるメッシュ。県境のメッシュ（複数の都道府県にかかる）も含める。
SELECT
  CAST(mesh_code AS INT64) AS mesh_code,
  ST_X(mesh_center_point) AS lon,
  ST_Y(mesh_center_point) AS lat,
  source_lg_codes5[SAFE_OFFSET(0)] AS lg_code5,
  ARRAY_LENGTH(pref_codes) AS pref_count
FROM `{{mesh_table}}`
WHERE {{pref_code}} IN UNNEST(pref_codes)
ORDER BY 1
