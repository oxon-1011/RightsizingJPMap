-- 医療機関。病院（施設の区分が 1）で、座標のある施設だけを出す。診療所と歯科診療所は出さない。
-- facility_id は、リンクテーブルを計算したジョブの入力と同じ ID である。
-- facility_idx は、この書き出しの中だけで通じる 0 からの連番である。
-- conditions は、対応する傷病の一覧である（長野県「機能別医療機関の一覧」による）。名前は src/core/study-20/data.ts の CONDITIONS と合わせる。
SELECT
  ROW_NUMBER() OVER (ORDER BY mednavi_id) - 1 AS facility_idx,
  mednavi_id AS facility_id,
  facility_name, lg_code5, address, lat, lon, bed_total, as_of_date,
  ARRAY_TO_STRING(ARRAY(
    SELECT c.name FROM UNNEST([
      STRUCT("severe" AS name, patient_condition_severe_flg AS flg),
      STRUCT("stroke" AS name, patient_condition_stroke_acute_flg AS flg),
      STRUCT("myocardial_infarction" AS name, patient_condition_myocardial_infarction_acute_flg AS flg),
      STRUCT("aortic_dissection" AS name, patient_condition_aortic_dissection_acute_flg AS flg),
      STRUCT("perinatal" AS name, patient_condition_perinatal_emergency_flg AS flg),
      STRUCT("child" AS name, patient_condition_child_severe_flg AS flg)
    ]) AS c WITH OFFSET AS pos
    WHERE c.flg = 1
    ORDER BY pos
  ), " ") AS conditions
FROM `{{medi_facility_table}}`
WHERE facility_category_code = "1" AND lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180
ORDER BY 1
