// 検討ページ（study-20）。16:9 の枠に、左から、設定と条件、地図、集計値とグラフを並べ、下の帯に注記と出典を置く。
// 枠の拡大と縮小は study.css が行う。

import { ATTRIBUTION_DETAILS_URL } from "../../app/links";
import { useStudyStore } from "../../app/study-20/instance";
import { ON_SCENE_MIN } from "../../core/study-20/mesh-table";
import { BASE_YEAR } from "../../core/study-20/sql";
import { Link } from "../dads/Link";
import { ChartsPanel } from "./ChartsPanel";
import { MapPanel } from "./MapPanel";
import { SettingsPanel } from "./SettingsPanel";

/** OpenStreetMap の著作権とライセンスのページ。到達時間は、OpenStreetMap の道路のデータから計算した */
const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

const Notes = () => (
  <footer className="col-span-3 flex flex-col gap-1 bg-white px-4 py-1 text-oln-14N-100 text-solid-gray-600">
    <p className="truncate">
      総所要時間は、消防の施設からメッシュまでと、そこから病院までを車で走る時間の推計に、現場での活動の{" "}
      {ON_SCENE_MIN} 分（全国の平均）を足した値で、通報からの時間ではない。対象は {BASE_YEAR}{" "}
      年に人口のあるメッシュ、候補は県内の施設である。
    </p>
    <p className="truncate">
      推計搬送人員は、年齢の区分ごとの全国の搬送率（2024
      年）が将来も変わらないとして、メッシュの将来人口に掛けた値である。年齢の内訳が秘匿されたメッシュは値がなく、合計に入らない。
    </p>
    <p className="truncate">
      搬送率：消防庁「救急・救助の現況」と総務省「人口推計」から計算。病院が対応する傷病：長野県「機能別医療機関の一覧」（令和7年10月1日現在）。二次医療圏：長野県の保健医療計画と、国土数値情報（行政区域データ）を加工して作成。
    </p>
    <p className="flex items-baseline gap-2">
      <span className="min-w-0 truncate">
        人口と消防の施設：国土数値情報（メッシュ別将来推計人口（R6国政局推計）、消防署データ）、病院：医療情報ネットのオープンデータ（厚生労働省）を加工して作成。
        道路：
        <Link href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">
          © OpenStreetMap contributors
        </Link>
      </span>
      <Link className="shrink-0" href={ATTRIBUTION_DETAILS_URL} target="_blank" rel="noreferrer">
        出典の詳細
      </Link>
    </p>
  </footer>
);

export const StudyPage = () => {
  const status = useStudyStore((s) => s.status);
  return (
    <main className="grid h-dvh place-items-center overflow-hidden bg-solid-gray-800 font-sans">
      <div className="study-stage relative grid grid-cols-[2fr_6fr_4fr] grid-rows-[minmax(0,1fr)_auto] bg-solid-gray-100">
        <SettingsPanel />
        <MapPanel />
        <ChartsPanel />
        <Notes />
        {status.kind !== "ready" && (
          <div
            role="status"
            className="absolute top-1/2 left-1/2 flex max-w-[40rem] -translate-x-1/2 -translate-y-1/2 flex-col gap-1 rounded-8 bg-white px-6 py-4 shadow-2"
          >
            {status.kind === "loading" ? (
              <p className="text-std-16N-170 text-solid-gray-800">データを読み込んでいる。</p>
            ) : (
              <>
                <p className="text-std-16B-170 text-solid-gray-900">データを表示できない。</p>
                <p className="text-dns-14N-130 text-solid-gray-800">{status.message}</p>
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
};
