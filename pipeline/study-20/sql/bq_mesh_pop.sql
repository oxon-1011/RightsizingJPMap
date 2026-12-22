-- メッシュと年ごとの人口。メッシュ全体の値で、県境のメッシュを都道府県で按分しない。
-- PTN は秘匿のない総数、PT00 は年齢の区分の合計、PTA から PTD は 0〜14、15〜64、65 以上、75 以上。
-- PT01 から PT20 は 5 歳階級（0〜4、5〜9、…、90〜94、95 以上）。推計搬送人員を計算するために書き出し、ページには配らない。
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
  MAX(IF(item = 'PT01', value, NULL)) AS pt01,
  MAX(IF(item = 'PT02', value, NULL)) AS pt02,
  MAX(IF(item = 'PT03', value, NULL)) AS pt03,
  MAX(IF(item = 'PT04', value, NULL)) AS pt04,
  MAX(IF(item = 'PT05', value, NULL)) AS pt05,
  MAX(IF(item = 'PT06', value, NULL)) AS pt06,
  MAX(IF(item = 'PT07', value, NULL)) AS pt07,
  MAX(IF(item = 'PT08', value, NULL)) AS pt08,
  MAX(IF(item = 'PT09', value, NULL)) AS pt09,
  MAX(IF(item = 'PT10', value, NULL)) AS pt10,
  MAX(IF(item = 'PT11', value, NULL)) AS pt11,
  MAX(IF(item = 'PT12', value, NULL)) AS pt12,
  MAX(IF(item = 'PT13', value, NULL)) AS pt13,
  MAX(IF(item = 'PT14', value, NULL)) AS pt14,
  MAX(IF(item = 'PT15', value, NULL)) AS pt15,
  MAX(IF(item = 'PT16', value, NULL)) AS pt16,
  MAX(IF(item = 'PT17', value, NULL)) AS pt17,
  MAX(IF(item = 'PT18', value, NULL)) AS pt18,
  MAX(IF(item = 'PT19', value, NULL)) AS pt19,
  MAX(IF(item = 'PT20', value, NULL)) AS pt20,
  LOGICAL_OR(EXISTS (
    SELECT 1 FROM UNNEST(source_details) AS d WHERE COALESCE(d.suppression_flag, '') != ''
  )) AS masked
FROM `{{pop_table}}`
WHERE is_latest
  AND (item IN ('PTN', 'PT00', 'PTA', 'PTB', 'PTC', 'PTD') OR REGEXP_CONTAINS(item, r'^PT(0[1-9]|1[0-9]|20)$'))
  AND mesh_code IN (SELECT mesh_code FROM `{{mesh_table}}` WHERE {{pref_code}} IN UNNEST(pref_codes))
GROUP BY 1, 2
ORDER BY 1, 2
