-- 消防の施設。座標のある施設だけを出す。
-- 所要時間を計算した施設（リンクテーブルにある施設）だけを出す。施設の表に座標が足されても、所要時間を計算し直すまでは出さない。
-- facility_id は、リンクテーブルを計算したジョブの入力と同じ式で作る。式を変えると、リンクテーブルと結べなくなる。
-- facility_idx は、この書き出しの中だけで通じる 0 からの連番である。
SELECT
  ROW_NUMBER() OVER (ORDER BY hq_id, facility_kind, station_name) - 1 AS facility_idx,
  TO_HEX(SHA256(TO_JSON_STRING(STRUCT(facility_kind, hq_id, station_name)))) AS facility_id,
  facility_kind, hq_id, hq_name, station_name, lat, lon,
  ambulance_count, ambulance_status, ambulance_as_of_date
FROM `{{fire_station_table}}`
WHERE lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180
  AND TO_HEX(SHA256(TO_JSON_STRING(STRUCT(facility_kind, hq_id, station_name)))) IN (
    SELECT facility_id FROM `{{known_links_table}}`
  )
ORDER BY 1
