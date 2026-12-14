-- 医療機関。病院（施設の区分が 1）で、座標のある施設だけを出す。診療所と歯科診療所は出さない。
-- facility_id は、リンクテーブルを計算したジョブの入力と同じ ID である。
-- facility_idx は、この書き出しの中だけで通じる 0 からの連番である。
SELECT
  ROW_NUMBER() OVER (ORDER BY mednavi_id) - 1 AS facility_idx,
  mednavi_id AS facility_id,
  facility_name, lg_code5, address, lat, lon, bed_total, as_of_date
FROM `{{medi_facility_table}}`
WHERE facility_category_code = "1" AND lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180
ORDER BY 1
