// 集計値の3つのカード。右の列のいちばん上の場所に固定し、列を閉じても動かさずに、地図の上に浮かせる。

import { useStudyStore } from "../../app/study-20/instance";
import { kpis } from "./view";

export const KpiCards = () => {
  const result = useStudyStore((s) => s.result);
  const timeMode = useStudyStore((s) => s.state.settings.timeMode);
  const hasTime = useStudyStore((s) => s.data?.hasTime[timeMode] ?? false);
  const thresholdMin = useStudyStore((s) => s.state.settings.thresholdMin);
  const year = useStudyStore((s) => s.loaded?.year ?? null);
  if (result === null) return null;
  return (
    <ul className="study-kpis pointer-events-none absolute top-2 right-2 z-20 grid grid-cols-3 gap-2">
      {kpis(result, thresholdMin, hasTime, timeMode).map((kpi) => (
        <li
          key={kpi.label}
          className="study-kpi pointer-events-auto flex flex-col gap-1 rounded-8 bg-white p-2"
        >
          <p className="text-dns-14N-130 text-solid-gray-600">
            {kpi.label}
            {year !== null && `（${year} 年）`}
          </p>
          <p className="text-std-24B-150 text-solid-gray-900 tabular-nums">{kpi.value}</p>
          <p className="text-dns-14N-130 text-solid-gray-600">{kpi.note}</p>
        </li>
      ))}
    </ul>
  );
};
