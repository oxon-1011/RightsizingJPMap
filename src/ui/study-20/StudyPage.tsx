// 検討ページ（study-20）。16:9 の枠に地図を敷き、左に設定と条件、右に集計値とグラフの列を重ね、下の帯に注記と出典を置く。
// 左右の列は閉じられる。閉じても、年と集計値は地図の上に残す。
// 枠の拡大と縮小は study.css が行う。

import type { CSSProperties } from "react";
import { ATTRIBUTION_DETAILS_URL } from "../../app/links";
import { useStudyStore } from "../../app/study-20/instance";
import { PANEL_EASING_CSS, PANEL_MS, PANEL_SHARE } from "../../core/study-20/layout";
import { ON_SCENE_MIN } from "../../core/study-20/mesh-table";
import { BASE_YEAR } from "../../core/study-20/sql";
import { Link } from "../dads/Link";
import { ChartsPanel } from "./ChartsPanel";
import { KpiCards } from "./KpiCards";
import { MapPanel } from "./MapPanel";
import { SearchPalette } from "./SearchPalette";
import { SettingsPanel } from "./SettingsPanel";
import { SidePanel } from "./SidePanel";
import { YearCard } from "./YearCard";

/** OpenStreetMap の著作権とライセンスのページ。到達時間は、OpenStreetMap の道路のデータから計算した */
const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

/** study.css に渡す、列の幅と動き。地図の余白と同じ値を使う */
const LAYOUT_VARS = {
  "--left-width": `${PANEL_SHARE.left * 100}rem`,
  "--right-width": `${PANEL_SHARE.right * 100}rem`,
  "--panel-ms": `${PANEL_MS}ms`,
  "--panel-easing": PANEL_EASING_CSS,
} as CSSProperties;

// 文字は 9/16 rem（DADS の段階にない大きさ）で、本文の 14/16 rem より小さくする（持ち主、2026-12-22）。
// 色は、白との比が 4.5 以上になるいちばん薄いグレー（SolidGray 536、4.54）
const Notes = () => (
  <footer className="flex flex-col bg-white px-4 py-1 text-[0.5625rem] text-solid-gray-536 leading-[1.4] [&_svg]:size-2.5">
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
  const panels = useStudyStore((s) => s.panels);
  return (
    <main className="grid h-dvh place-items-center overflow-hidden bg-solid-gray-800 font-sans">
      <div className="study-stage relative grid grid-rows-[minmax(0,1fr)_auto] bg-solid-gray-100">
        <div
          className="study-workspace relative overflow-clip"
          style={LAYOUT_VARS}
          data-left={panels.left ? "open" : "closed"}
          data-right={panels.right ? "open" : "closed"}
        >
          <YearCard />
          <SidePanel side="left" name="設定の列" className="bg-white">
            <SettingsPanel />
          </SidePanel>
          <MapPanel />
          <KpiCards />
          <SidePanel side="right" name="グラフの列" className="bg-solid-gray-100">
            <ChartsPanel />
          </SidePanel>
        </div>
        <Notes />
        <SearchPalette />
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
