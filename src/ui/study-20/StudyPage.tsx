// 検討ページ（study-20）。16:9 の枠に、左から、設定と条件、地図、集計値とグラフを並べ、下の帯に注記と出典を置く。
// 枠の拡大と縮小は study.css が行う。

import { ATTRIBUTION_DETAILS_URL } from "../../app/links";
import { useStudyStore } from "../../app/study-20/instance";
import { BASE_YEAR } from "../../core/study-20/sql";
import { Link } from "../dads/Link";
import { ChartsPanel } from "./ChartsPanel";
import { MapPanel } from "./MapPanel";
import { SettingsPanel } from "./SettingsPanel";

/** OpenStreetMap の著作権とライセンスのページ。到達時間は、OpenStreetMap の道路のデータから計算した */
const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

const Notes = () => (
  <footer className="col-span-3 flex items-baseline gap-4 bg-white px-4 py-1 text-oln-14N-100 text-solid-gray-600">
    <p className="min-w-0 flex-1 truncate">
      時間は、施設からメッシュの中心までの自動車の所要時間の推計で、通報から到着までの時間ではない。
      対象は {BASE_YEAR}{" "}
      年に人口のあるメッシュで、県境をまたぐメッシュも全体を数える。候補は県内の消防の施設だけである。
    </p>
    <p className="shrink-0">
      人口と消防の施設：国土数値情報（メッシュ別将来推計人口（R6国政局推計）、消防署データ）を加工して作成。
      道路：
      <Link href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </Link>
      。
      <Link href={ATTRIBUTION_DETAILS_URL} target="_blank" rel="noreferrer">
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
