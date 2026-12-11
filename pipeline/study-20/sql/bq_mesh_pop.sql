-- メッシュと年ごとの人口。メッシュ全体の値で、県境のメッシュを都道府県で按分しない。
-- PTN は秘匿のない総数、PT00 は年齢の区分の合計、PTA から PTD は 0〜14、15〜64、65 以上、75 以上。
-- masked は、その年に秘匿記号（* は秘匿対象、@ は合算先）が付いているかどうか。
-- 付いているメッシュの年齢の区分は、自分のメッシュの値でない（docs/design/base-data.md の「秘匿と合算」）。
SELECT
  CAST(mesh_code AS INT64) AS mesh_code,
  year,
  MAX(IF(item = 'PTN', value, NULL)) AS ptn,
  MAX(IF(item = 'PT00', value, NULL)) AS pt00,
  MAX(IF(item = 'PTA', value, NULL)) AS pta,
  MAX(IF(item = 'PTB', value, NULL)) AS ptb,
  MAX(IF(item = 'PTC', value, NULL)) AS ptc,
  MAX(IF(item = 'PTD', value, NULL)) AS ptd,
  LOGICAL_OR(EXISTS (
    SELECT 1 FROM UNNEST(source_details) AS d WHERE COALESCE(d.suppression_flag, '') != ''
  )) AS masked
FROM `{{pop_table}}`
WHERE is_latest
  AND item IN ('PTN', 'PT00', 'PTA', 'PTB', 'PTC', 'PTD')
  AND mesh_code IN (SELECT mesh_code FROM `{{mesh_table}}` WHERE {{pref_code}} IN UNNEST(pref_codes))
GROUP BY 1, 2
ORDER BY 1, 2
