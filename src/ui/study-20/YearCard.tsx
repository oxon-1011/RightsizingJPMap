// 推計人口の年。左の列を開いている間は列の中に収まり、閉じている間は地図の上に浮くカードになる。
// 1つの要素を動かして両方を兼ねるので、列とは別に、列の上に重ねて置く（動きは study.css の .study-year）。

import { study, useStudyStore } from "../../app/study-20/instance";
import { YEARS } from "../../core/study-20/sql";
import { withSettings } from "../../core/study-20/state";

const FIRST_YEAR = YEARS[0] ?? 2025;
const LAST_YEAR = YEARS[YEARS.length - 1] ?? 2070;

export const YearCard = () => {
  const year = useStudyStore((s) => s.state.settings.year);
  const busy = useStudyStore((s) => s.busy);
  return (
    <div className="study-year study-slide absolute top-0 left-0 z-20 flex flex-col gap-1 rounded-8 bg-white p-2">
      <div className="flex items-baseline gap-2">
        <p className="mr-auto text-dns-14B-130 text-solid-gray-800">推計人口の年</p>
        <p className="text-std-28B-150 text-solid-gray-900 tabular-nums">{year}</p>
        <p className="text-dns-14N-130 text-solid-gray-600">{busy ? "読み込み中" : "年"}</p>
      </div>
      <input
        type="range"
        aria-label="推計人口の年"
        className="w-full accent-key-900"
        min={FIRST_YEAR}
        max={LAST_YEAR}
        step={5}
        value={year}
        onChange={(e) => {
          const next = Number(e.currentTarget.value);
          study.update((s) => withSettings(s, { year: next }));
        }}
      />
      <div className="flex justify-between text-oln-14N-100 text-solid-gray-600 tabular-nums">
        <span>{FIRST_YEAR}</span>
        <span>{LAST_YEAR}</span>
      </div>
    </div>
  );
};
