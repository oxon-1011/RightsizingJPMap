# 検討ページ（study-20）のデータの書き出し

検討ページ（`/RightsizingJPMap/study-20/`）が読むデータを、BigQuery から書き出して Parquet にする手順である。
ベースデータ（[../README.md](../README.md)）とは別の版を持ち、別の GitHub Release に置く。

## 要るもの

- `bq`（Google Cloud SDK）と、もとの表を読む権限。もとの表は、次の6つである
  - 消防の施設の表
  - 消防の施設からメッシュへの到達時間の表（リンクテーブル）。1km と 500m
  - 医療機関の表
  - 1km メッシュから医療機関への到達時間の表（リンクテーブル）
  - メッシュのマスタと将来推計人口のデータセット
- もとの表の名前を書いた `tables.env`。`tables.env.example` を写して、値を入れる
- DuckDB CLI（`mise install` で入る）

## 流し方

```bash
mise exec -- bash pipeline/study-20/export.sh
```

段階を分けて流すこともできる。

| 段階 | すること |
|---|---|
| `fetch` | BigQuery から CSV を `pipeline/.cache/study-20/` に書き出す |
| `convert` | CSV を Parquet にして `pipeline/study-20/out/` に置き、`manifest.json` と `SHA256SUMS` を作る |
| `check` | 生成物を検査する（`sql/check.sql` と、リンクテーブルの組ごとの `sql/check_links.sql`） |

もとの表の名前は公開しない。
`tables.env`（Git に入れない）か、同じ名前の環境変数で渡し、スクリプト、生成物、`manifest.json` には書かない。
使うのは `fetch` だけで、`convert` と `check` は名前がなくても流れる。
リンクテーブルの名前は、計算し直すと変わるので、そのときに `tables.env` を書き換える。

## 生成物

データはスタースキーマである。
リンクテーブルを中心に置き、メッシュの表と施設の表をつなぐ。
ページが読むのは、メッシュ、人口、拠点、最寄りの4種類である。
消防の施設の表と、すべての組を持つリンクテーブルは、ほかの使い道のために Release に置く。

| ファイル | 1行の単位 | 列 |
|---|---|---|
| `mesh_<大きさ>.parquet` | メッシュ | `mesh_code`、`lon`、`lat`（中心）、`lg_code5`、`pref_count`（かかる都道府県の数） |
| `mesh_pop_<大きさ>.parquet` | メッシュと年 | `mesh_code`、`year`、`ptn`（総数）、`pt00`（年齢の区分の合計）、`pta`、`ptb`、`ptc`、`ptd`（0〜14 歳、15〜64 歳、65 歳以上、75 歳以上）、`masked`（秘匿の印） |
| `links_<施設の種類>_<大きさ>.parquet` | メッシュと施設の組 | `mesh_code`、`facility_idx`、`time_sec`、`distance_km`、`rank`（そのメッシュで近い順） |
| `nearest_<施設の種類>_<大きさ>.parquet` | メッシュ | `mesh_code`、`site_idx`（最寄りの拠点）、`time_sec`、`distance_km` |
| `facilities_fire.parquet` | 消防の施設 | `facility_idx`、`site_idx`、`facility_id`、`facility_kind`、`hq_id`、`hq_name`、`station_name`、`lat`、`lon`、`ambulance_count`、`ambulance_status`、`ambulance_as_of_date` |
| `sites_fire.parquet` | 消防の拠点 | `site_idx`、`facility_kind`、`hq_name`、`station_name`、`with_hq`（消防本部が同じ場所にあるか）、`lat`、`lon`、`ambulance_count`、`ambulance_as_of_date`、`facility_ids`（まとめた施設の `facility_id`） |
| `facilities_medical.parquet` | 病院 | `facility_idx`、`site_idx`（`facility_idx` と同じ）、`facility_id`、`facility_name`、`lg_code5`、`address`、`lat`、`lon`、`bed_total`（病床の数の合計）、`as_of_date`（もとのデータの基準日） |
| `manifest.json` | | 書き出した日時、あるファイルの一覧、リンクテーブルの道路のデータと時間の向き |

大きさは `1km` と `500m`、施設の種類は `fire`（消防）と `medical`（病院）である。
リンクテーブルがあるのは、消防の 1km と 500m、病院の 1km である。
組を足すときは、`export.sh` の `LINK_SETS` と、`sql/to_parquet.sql` の書き出しと目録を合わせて変える。
ページは `manifest.json` を読み、リンクテーブルがない組では時間を空にする。

病院の 500m がないのは、もとの表が、メッシュごとに近い 10 件の医療機関だけを持つからである。
診療所と歯科診療所が先に入るので、病院が 10 件の中にあるメッシュは半分ほどしかなく、残りは最寄りの病院が決まらない。

知っておくことは次のとおり。

- **施設の番号**：`facility_idx` は、この書き出しの中だけで通じる 0 からの連番である。書き出すたびに変わりうるので、ファイルをまたいで混ぜない。変わらない ID は `facility_id` である。 施設と拠点の番号、順位は、16 ビットの符号なし整数で持つ（施設が 256 を超える都道府県でも、あふれないようにするため）。
- **消防本部**：種別が `hq` の施設は、署の名前（`station_name`）を持たない。
- **救急車の台数**：`ambulance_status` が `unknown` の施設は、台数（`ambulance_count`）を持たない。
- **拠点**：同じ座標の施設を1つにまとめたものである。消防本部と消防署が同じ座標にある組が 9 つあり、98 の施設が 89 の拠点になる。同じ座標の施設は、どのメッシュへの時間も同じで、順位 1 がどちらに付くかが偶然で決まる。そのまま最寄りを数えると、施設ごとの集計が2つに割れるので、ページは拠点を単位にする。拠点の種別と署の名前は、消防本部でない施設のものにする。救急車の台数は、拠点の施設の合計で、台数の分からない施設が1つでもあれば、分からないままにする。
- **最寄り**：`nearest` は、リンクテーブルの順位 1 の行の施設を、拠点に替えたものである。
- **秘匿の印**：`masked` が真の行は、年齢の区分の人口が、そのメッシュの値でない（もとのデータの秘匿と合算）。ページは、その行の高齢化率を値なしにする。もとの表の印をそのまま持ち、差から推し量ることはしない。
- **県境のメッシュ**：人口はメッシュ全体の値で、都道府県で按分していない。
- **年齢の区分**：2020 年の行は、年齢の区分ごとの人口を持たない。
- **到達時間**：OpenStreetMap の道路で、車で走る時間を計算したものである。向きは、消防が施設からメッシュの中心へ、病院がメッシュの中心から施設へである（`manifest.json` の `direction`）。施設がメッシュの中心のすぐそばにあると、時間が 0 になることがある。
- **リンクのないメッシュ**：経路を計算できなかったメッシュは、リンクテーブルに行がない（消防の 500m に 1 つ）。ページは、そのメッシュの時間を値なしにする。
- **座標のない消防の施設**：もとの表の 108 施設のうち、10 施設は座標がなく、施設の表にもリンクテーブルにも入っていない。その近くのメッシュは、時間が実際より長く出る。ここでは座標を補わない。
- **病院**：医療機関のうち、病院だけを出す（診療所と歯科診療所は出さない）。もとのリンクテーブルは医療機関のすべてを持つので、病院の行だけを残し、順位を病院の中で付け直す。病院は座標がどれも違うので、拠点にまとめない。ページは `facilities_medical.parquet` を拠点の表として読む。

## Release に置く

版は `src/core/study-20/data.ts` の `STUDY20_DATA_VERSION` で、Release の名前は `study-20-<版>` である。
`pipeline/study-20/out/` のファイルをすべてアセットにする。

```bash
gh release create study-20-v2 pipeline/study-20/out/* --title "study-20-v2" --notes "検討ページ（study-20）のデータ"
```

ファイルの形を変えたら、版を上げて、新しい Release を作る。
前の版の Release は消さない（前のコミットのページが読む）。

デプロイのとき、`pipeline/download.sh --site dist` が Release から取り出し、`dist/data/study-20/<版>/` に置く。
開発サーバーは、`pipeline/study-20/out/` を同じパスで配る（`tools/serve-data.ts`）。
Release より先にコードを main に push すると、デプロイが止まる。
