#!/usr/bin/env bash
# GitHub Release（data-<版>）から生成物を取り出し、指定したディレクトリに展開する（pipeline/README.md）。
#
# 使い方:
#   bash pipeline/download.sh pipeline/out    開発用。前処理を流さずに pipeline/out/ に置く
#   bash pipeline/download.sh --site dist     デプロイ用。dist/data/<版>/ に置く
#
# 版は src/core/data/schema.ts の DATA_VERSION から読む。置き場所に同じ名前のファイルがあれば止まる。
# 続けて、検討ページ（study-20）のデータを GitHub Release（study-20-<版>）から取り出す。
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
version=$(sed -nE 's/^export const DATA_VERSION = "([^"]+)";$/\1/p' "$root/src/core/data/schema.ts")
if [[ -z $version ]]; then
  echo "src/core/data/schema.ts から DATA_VERSION を読めなかった" >&2
  exit 1
fi

if [[ ${1:-} == --site ]]; then
  dest="${2:?サイトのディレクトリ（dist など）を指定する}/data/$version"
else
  dest="${1:?置き場所のディレクトリを指定する}"
fi

mkdir -p "$dest"
gh release download "data-$version" --dir "$dest"
# ディレクトリの移動は、かっこの中に閉じる。あとの置き場所（相対パス）が、呼び出した場所からずれないようにする
(
  cd "$dest"
  shasum -a 256 -c SHA256SUMS
  tar -xf admin_geom.tar
  tar -xf mesh_pref.tar
  rm admin_geom.tar mesh_pref.tar SHA256SUMS
)
echo "data-$version を $dest に取り出した"

# 検討ページ（study-20）のデータ。版は src/core/study-20/data.ts の STUDY20_DATA_VERSION から読む。
# 開発用の置き場所は、引数によらず pipeline/study-20/out/ である（tools/serve-data.ts がそこを配る）。
study_version=$(sed -nE 's/^export const STUDY20_DATA_VERSION = "([^"]+)";$/\1/p' "$root/src/core/study-20/data.ts")
if [[ -z $study_version ]]; then
  echo "src/core/study-20/data.ts から STUDY20_DATA_VERSION を読めなかった" >&2
  exit 1
fi
if [[ ${1:-} == --site ]]; then
  study_dest="$2/data/study-20/$study_version"
else
  study_dest="$root/pipeline/study-20/out"
fi
mkdir -p "$study_dest"
gh release download "study-20-$study_version" --dir "$study_dest"
(cd "$study_dest" && shasum -a 256 -c SHA256SUMS && rm SHA256SUMS)
echo "study-20-$study_version を $study_dest に取り出した"
