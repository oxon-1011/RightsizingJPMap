# 検討ページ（study-20）のデータの書き出し

検討ページ（`/RightsizingJPMap/study-20/`）が読むデータを、BigQuery から書き出して Parquet にする手順である。
ベースデータ（[../README.md](../README.md)）とは別の版を持ち、別の GitHub Release に置く。

## 要るもの

- `bq`（Google Cloud SDK）と、もとの表を読む権限。もとの表は、次の7つである
  - 消防の施設の表
  - 消防の施設からメッシュへの到達時間の表（リンクテーブル）。1km と 500m
  - 医療機関の表
  - メッシュから医療機関への到達時間の表（リンクテーブル）。1km と 500m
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

## マスタ

BigQuery にない対応と率は、`master/` に CSV で置き、Git で管理する。
使うのは `convert` と `check` である。

| ファイル | 1行の単位 | もと |
|---|---|---|
| `ems_transport_rate.csv` | 年齢の区分 | 搬送人員は、[消防庁「令和7年版 救急・救助の現況」](https://www.fdma.go.jp/pressrelease/houdou/items/kyuuki_20260116.pdf)の表7（令和6年中、全国）。人口は、[総務省「人口推計」](https://www.stat.go.jp/data/jinsui/2024np/)の第1表（2024 年 10 月 1 日、総人口、千人） |
| `age_class_map.csv` | 5 歳階級と年齢の区分の組 | 人口推計の第1表の、各歳別の人口 |
| `secondary_medical_area.csv` | 市町村 | [長野県「第3期信州保健医療総合計画」第6編](https://www.pref.nagano.lg.jp/kenko-fukushi/kenko/iryo/shisaku/documents/6hen.pdf) |

搬送率は、区分ごとの搬送人員を人口で割った値である。
新生児（生後 28 日未満）は、対応する人口がないので、0〜6 歳に含めた。
年齢の区分をまたぐ 5 歳階級（5〜9 歳と 15〜19 歳）は、2つの区分の率を、全国の各歳別の人口で重み付けして平均する。

## 生成物

データはスタースキーマである。
リンクテーブルを中心に置き、メッシュの表と施設の表をつなぐ。
ページが読むのは、メッシュ、人口、拠点、最寄り、二次医療圏の対応表の5種類である。
消防の施設の表と、すべての組を持つリンクテーブルは、ほかの使い道のために Release に置く。

| ファイル | 1行の単位 | 列 |
|---|---|---|
| `mesh_<大きさ>.parquet` | メッシュ | `mesh_code`、`lon`、`lat`（中心）、`lg_code5`、`pref_count`（かかる都道府県の数） |
| `mesh_pop_<大きさ>.parquet` | メッシュと年 | `mesh_code`、`year`、`ptn`（総数）、`pt00`（年齢の区分の合計）、`pta`、`ptb`、`ptc`、`ptd`（0〜14 歳、15〜64 歳、65 歳以上、75 歳以上）、`masked`（秘匿の印）、`demand`（推計搬送人員、人/年） |
| `links_<施設の種類>_<大きさ>.parquet` | メッシュと施設の組 | `mesh_code`、`facility_idx`、`time_sec`、`distance_km`、`rank`（そのメッシュで近い順） |
| `nearest_<施設の種類>_<大きさ>.parquet` | メッシュ | `mesh_code`、`site_idx`（最寄りの拠点）、`time_sec`、`distance_km` |
| `nearest_medical_<傷病>_<大きさ>.parquet` | メッシュ | `nearest_medical_<大きさ>.parquet` と同じ。その傷病に対応する病院だけでの最寄り |
| `facilities_fire.parquet` | 消防の施設 | `facility_idx`、`site_idx`、`facility_id`、`facility_kind`、`hq_id`、`hq_name`、`station_name`、`lat`、`lon`、`ambulance_count`、`ambulance_status`、`ambulance_as_of_date` |
| `sites_fire.parquet` | 消防の拠点 | `site_idx`、`facility_kind`、`hq_name`、`station_name`、`with_hq`（消防本部が同じ場所にあるか）、`lat`、`lon`、`ambulance_count`、`ambulance_as_of_date`、`facility_ids`（まとめた施設の `facility_id`） |
| `facilities_medical.parquet` | 病院 | `facility_idx`、`site_idx`（`facility_idx` と同じ）、`facility_id`、`facility_name`、`lg_code5`、`address`、`lat`、`lon`、`bed_total`（病床の数の合計）、`as_of_date`（もとのデータの基準日）、`conditions`（対応する傷病の一覧） |
| `secondary_medical_area.csv` | 市町村 | `lg_code5`、`municipality`、`area`（二次医療圏の名前） |
| `manifest.json` | | 書き出した日時、あるファイルの一覧、リンクテーブルの道路のデータと時間の向き、傷病ごとの最寄りの表の一覧 |

大きさは `1km` と `500m`、施設の種類は `fire`（消防）と `medical`（病院）である。
リンクテーブルは、消防と病院のどちらにも、1km と 500m がある。
組を足すときは、`export.sh` の `LINK_SETS` と、`sql/to_parquet.sql` の書き出しと目録を合わせて変える。
ページは `manifest.json` を読み、リンクテーブルがない組では時間を空にする。

知っておくことは次のとおり。

- **施設の番号**：`facility_idx` は、この書き出しの中だけで通じる 0 からの連番である。書き出すたびに変わりうるので、ファイルをまたいで混ぜない。変わらない ID は `facility_id` である。 施設と拠点の番号、順位は、16 ビットの符号なし整数で持つ（施設が 256 を超える都道府県でも、あふれないようにするため）。
- **消防本部**：種別が `hq` の施設は、署の名前（`station_name`）を持たない。
- **救急車の台数**：`ambulance_status` が `unknown` の施設は、台数（`ambulance_count`）を持たない。
- **拠点**：同じ座標の施設を1つにまとめたものである。消防本部と消防署が同じ座標にある組があるので、拠点の数は施設の数より少ない（数は `manifest.json` の `rows` と `sites` にある）。同じ座標の施設は、どのメッシュへの時間も同じで、順位 1 がどちらに付くかが偶然で決まる。そのまま最寄りを数えると、施設ごとの集計が2つに割れるので、ページは拠点を単位にする。拠点の種別と署の名前は、消防本部でない施設のものにする。救急車の台数は、拠点の施設の合計で、台数の分からない施設が1つでもあれば、分からないままにする。
- **最寄り**：`nearest` は、リンクテーブルの順位 1 の行の施設を、拠点に替えたものである。
- **秘匿の印**：`masked` が真の行は、年齢の区分の人口が、そのメッシュの値でない（もとのデータの秘匿と合算）。ページは、その行の高齢化率を値なしにする。もとの表の印をそのまま持ち、差から推し量ることはしない。
- **県境のメッシュ**：人口はメッシュ全体の値で、都道府県で按分していない。
- **年齢の区分**：2020 年の行は、年齢の区分ごとの人口を持たない。
- **到達時間**：OpenStreetMap の道路で、車で走る時間を計算したものである。向きは、消防が施設からメッシュの中心へ、病院がメッシュの中心から施設へである（`manifest.json` の `direction`）。施設がメッシュの中心のすぐそばにあると、時間が 0 になることがある。
- **リンクのないメッシュ**：経路を計算できなかったメッシュは、リンクテーブルに行がない（500m に 1 つ。消防にも病院にも、同じメッシュの行がない）。ページは、そのメッシュの時間を値なしにする。
- **到達時間のない消防の施設**：施設の表とリンクテーブルは、1km の到達時間の表にある施設だけに絞って書き出す。もとの施設の表に行や座標が足されても、到達時間を計算し直すまでは出さない。計算し直した表が届いたら、`tables.env` の名前を替え、`fetch` からやり直して版を上げる。`v4` までは、座標のない 10 施設が入っていなかった。`v5` で、もとの表の 108 施設がすべて入った。
- **推計搬送人員**：`demand` は、5 歳階級の人口に搬送率を掛けて足した値である。`masked` が真の行と 2020 年の行は、値を持たない。5 歳階級の人口は書き出さない。
- **傷病**：`severe`（重篤）、`stroke`（脳卒中疑い）、`myocardial_infarction`（心筋梗塞疑い）、`aortic_dissection`（大動脈解離疑い）、`perinatal`（妊産婦）、`child`（小児）の6つで、名前は `src/core/study-20/data.ts` の `CONDITIONS` と合わせる。病院が対応するかどうかは、長野県「機能別医療機関の一覧」（令和7年10月1日現在）による。
- **病院**：医療機関のうち、病院だけを出す（診療所と歯科診療所は出さない）。もとのリンクテーブルは、メッシュと医療機関のすべての組を持つので、病院の行だけを残し、順位を病院の中で付け直す。病院は座標がどれも違うので、拠点にまとめない。ページは `facilities_medical.parquet` を拠点の表として読む。

## Release に置く

版は `src/core/study-20/data.ts` の `STUDY20_DATA_VERSION` で、Release の名前は `study-20-<版>` である。
`pipeline/study-20/out/` のファイルをすべてアセットにする。

```bash
gh release create study-20-v5 pipeline/study-20/out/* --title "study-20-v5" --notes "検討ページ（study-20）のデータ"
```

ファイルの形を変えたら、版を上げて、新しい Release を作る。
前の版の Release は消さない（前のコミットのページが読む）。

デプロイのとき、`pipeline/download.sh --site dist` が Release から取り出し、`dist/data/study-20/<版>/` に置く。
開発サーバーは、`pipeline/study-20/out/` を同じパスで配る（`tools/serve-data.ts`）。
Release より先にコードを main に push すると、デプロイが止まる。
