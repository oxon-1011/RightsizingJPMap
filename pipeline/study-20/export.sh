#!/usr/bin/env bash
# 検討ページ（study-20）のデータを BigQuery から書き出し、Parquet にして、検査する。
# 手順と前提は pipeline/study-20/README.md に書いてある。
#
# 使い方：pipeline/study-20/export.sh [段階...]
#   段階を省くと all（fetch から check まで）を流す。
#   fetch    BigQuery から CSV を書き出す（bq と、2つのプロジェクトを読む権限が要る）
#   convert  CSV を Parquet にし、manifest.json と SHA256SUMS を作る
#   check    生成物を検査する
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$HERE/../.." && pwd)"
SQL_DIR="$HERE/sql"
RAW_DIR="$ROOT_DIR/pipeline/.cache/study-20"
OUT_DIR="$HERE/out"
MASTER_DIR="$HERE/master"

# もとの表の名前は公開しないので、ここには書かない。Git に入れない tables.env か、環境変数で渡す（fetch だけが使う）
PREF_CODE=20
TABLES_FILE="$HERE/tables.env"

export DUCKDB_AGENT_MODE=0
export PYTHONWARNINGS=ignore

log() { printf '\n== %s\n' "$*"; }
die() { printf 'エラー：%s\n' "$*" >&2; exit 1; }

# bq_csv <出力の名前> <SQL ファイル> [名前=値 ...]
# SQL の中の {{名前}} を値に置き換えてから流す。表の名前は問い合わせのパラメータにできないためである。
bq_csv() {
  local name="$1" file="$2" sql
  shift 2
  sql="$(cat "$file")"
  local pair
  for pair in "$@"; do
    sql="${sql//\{\{${pair%%=*}\}\}/${pair#*=}}"
  done
  echo "-- $name.csv"
  # SQL はコメントの -- で始まるので、引数でなく標準入力で渡す
  printf '%s\n' "$sql" |
    bq query --use_legacy_sql=false --format=csv --max_rows=5000000 --quiet > "$RAW_DIR/$name.csv"
  [[ -s "$RAW_DIR/$name.csv" ]] || die "$name.csv が空である"
}

stage_fetch() {
  command -v bq >/dev/null || die "bq がない（Google Cloud SDK）"
  # shellcheck source=/dev/null
  [[ ! -f "$TABLES_FILE" ]] || source "$TABLES_FILE"
  local FIRE_STATION_TABLE="${STUDY20_FIRE_STATION_TABLE:-}"
  local FIRE_LINKS_1KM_TABLE="${STUDY20_FIRE_LINKS_1KM_TABLE:-}"
  local FIRE_LINKS_500M_TABLE="${STUDY20_FIRE_LINKS_500M_TABLE:-}"
  local MEDI_FACILITY_TABLE="${STUDY20_MEDI_FACILITY_TABLE:-}"
  local MEDI_LINKS_1KM_TABLE="${STUDY20_MEDI_LINKS_1KM_TABLE:-}"
  local MEDI_LINKS_500M_TABLE="${STUDY20_MEDI_LINKS_500M_TABLE:-}"
  local POPULATION_DATASET="${STUDY20_POPULATION_DATASET:-}"
  [[ -n "$FIRE_STATION_TABLE" && -n "$FIRE_LINKS_1KM_TABLE" && -n "$FIRE_LINKS_500M_TABLE" &&
    -n "$MEDI_FACILITY_TABLE" && -n "$MEDI_LINKS_1KM_TABLE" && -n "$MEDI_LINKS_500M_TABLE" &&
    -n "$POPULATION_DATASET" ]] ||
    die "もとの表の名前がない。tables.env.example を tables.env に写して、値を入れる"
  mkdir -p "$RAW_DIR"
  log "BigQuery から書き出す"
  bq_csv facilities_fire "$SQL_DIR/bq_facilities_fire.sql" \
    "fire_station_table=$FIRE_STATION_TABLE" "known_links_table=$FIRE_LINKS_1KM_TABLE"
  bq_csv links_fire_1km "$SQL_DIR/bq_links_fire.sql" \
    "fire_station_table=$FIRE_STATION_TABLE" "links_table=$FIRE_LINKS_1KM_TABLE" \
    "known_links_table=$FIRE_LINKS_1KM_TABLE"
  bq_csv links_fire_500m "$SQL_DIR/bq_links_fire.sql" \
    "fire_station_table=$FIRE_STATION_TABLE" "links_table=$FIRE_LINKS_500M_TABLE" \
    "known_links_table=$FIRE_LINKS_1KM_TABLE"
  bq_csv facilities_medical "$SQL_DIR/bq_facilities_medical.sql" "medi_facility_table=$MEDI_FACILITY_TABLE"
  bq_csv links_medical_1km "$SQL_DIR/bq_links_medical.sql" \
    "medi_facility_table=$MEDI_FACILITY_TABLE" "links_table=$MEDI_LINKS_1KM_TABLE"
  bq_csv links_medical_500m "$SQL_DIR/bq_links_medical.sql" \
    "medi_facility_table=$MEDI_FACILITY_TABLE" "links_table=$MEDI_LINKS_500M_TABLE"
  local size
  for size in 1km 500m; do
    bq_csv "mesh_$size" "$SQL_DIR/bq_mesh.sql" \
      "mesh_table=$POPULATION_DATASET.mst_mesh$size" "pref_code=$PREF_CODE"
    bq_csv "mesh_pop_$size" "$SQL_DIR/bq_mesh_pop.sql" \
      "mesh_table=$POPULATION_DATASET.mst_mesh$size" \
      "pop_table=$POPULATION_DATASET.mlit_pop_proj_mesh${size}_aggregated" "pref_code=$PREF_CODE"
  done
}

stage_convert() {
  command -v duckdb >/dev/null || die "duckdb がない。mise install で入れる"
  [[ "$RAW_DIR$OUT_DIR" != *"'"* ]] || die "パスに ' を含めない"
  log "Parquet にする"
  rm -rf "$OUT_DIR"
  mkdir -p "$OUT_DIR"
  duckdb -bail -batch -no-init \
    -cmd "SET VARIABLE raw_dir = '$RAW_DIR'; SET VARIABLE out_dir = '$OUT_DIR';
SET VARIABLE master_dir = '$MASTER_DIR'; SET VARIABLE exported_at = '$(date -u +%Y-%m-%dT%H:%M:%SZ)';" \
    < "$SQL_DIR/to_parquet.sql"
  (cd "$OUT_DIR" && shasum -a 256 -- *.parquet *.csv manifest.json > SHA256SUMS)
  ls -l "$OUT_DIR"
}

# リンクテーブルのある、施設の種類とメッシュの大きさの組。to_parquet.sql の目録と合わせる
LINK_SETS=("fire 1km" "fire 500m" "medical 1km" "medical 500m")

stage_check() {
  log "検査する"
  duckdb -bail -batch -no-init \
    -cmd "SET VARIABLE out_dir = '$OUT_DIR'; SET VARIABLE master_dir = '$MASTER_DIR';" < "$SQL_DIR/check.sql"
  local set kind size
  for set in "${LINK_SETS[@]}"; do
    read -r kind size <<< "$set"
    echo "-- リンク：$kind、$size"
    duckdb -bail -batch -no-init \
      -cmd "SET VARIABLE out_dir = '$OUT_DIR'; SET VARIABLE kind = '$kind'; SET VARIABLE size = '$size';" \
      < "$SQL_DIR/check_links.sql"
  done
  (cd "$OUT_DIR" && shasum -a 256 -c SHA256SUMS)
}

stages=("$@")
[[ ${#stages[@]} -gt 0 ]] || stages=(all)
for stage in "${stages[@]}"; do
  case "$stage" in
    all) stage_fetch; stage_convert; stage_check ;;
    fetch) stage_fetch ;;
    convert) stage_convert ;;
    check) stage_check ;;
    *) die "知らない段階：$stage" ;;
  esac
done
