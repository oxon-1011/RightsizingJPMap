// 中央の列。地図と、その上に重ねる凡例、矩形の選択の切り替え、ポインタの下のメッシュと施設のカードを置く。

import { study, useStudyHover, useStudyStore } from "../../app/study-20/instance";
import { withSettings } from "../../core/study-20/state";
import { isVarKey, VAR_KEYS, VARS, varShortLabel } from "../../core/study-20/vars";
import { Button } from "../dads/Button";
import { Select } from "../dads/Select";
import { Legend } from "../Legend";
import { Card } from "./Card";
import { facilityCard, meshCard } from "./view";

/** 地図の要素ができたら地図をつなぎ、消えるときに片付ける（React 19 の ref の後始末） */
const attachMapElement = (el: HTMLDivElement | null) => {
  if (el === null) return;
  void study.attachMap(el);
  return () => study.detachMap();
};

const MapLegend = () => {
  const colorBy = useStudyStore((s) => s.state.settings.colorBy);
  const facilityKind = useStudyStore((s) => s.state.settings.facilityKind);
  const noTime = useStudyStore((s) => s.data !== null && !s.data.hasTime);
  const def = VARS[colorBy];
  return (
    <div className="flex w-60 flex-col gap-2 rounded-8 bg-white p-3 shadow-2">
      <Select
        blockSize="sm"
        className="w-full"
        aria-label="地図を塗る変数"
        value={colorBy}
        onChange={(e) => {
          const key = e.currentTarget.value;
          if (isVarKey(key)) study.update((s) => withSettings(s, { colorBy: key }));
        }}
      >
        {VAR_KEYS.map((key) => (
          <option key={key} value={key} disabled={key === "time" && noTime}>
            {varShortLabel(key, facilityKind)}（{VARS[key].unit}）
          </option>
        ))}
      </Select>
      <Legend
        classification={def.classification}
        scale={colorBy === "pop" ? "persons" : "number"}
      />
      <p className="flex items-center gap-2 text-oln-14N-100 text-solid-gray-600">
        <span className="size-3 shrink-0 bg-solid-gray-200" aria-hidden={true} />
        条件を満たさないメッシュ
      </p>
    </div>
  );
};

/** ポインタを動かすたびに変わるので、ほかの部品と分けて、描き直しをここに閉じ込める */
const HoverCards = () => {
  const mesh = useStudyHover((s) => s.mesh);
  const hovered = useStudyHover((s) => s.facility);
  const data = useStudyStore((s) => s.data);
  const base = useStudyStore((s) => s.base);
  const result = useStudyStore((s) => s.result);
  const facilities = useStudyStore((s) => s.facilities);
  const facilitiesByKind = useStudyStore((s) => s.facilitiesByKind);
  const selected = useStudyStore((s) => s.state.clauses.facilities);
  if (data === null || base === null || result === null) return null;
  // ポインタを置いている施設を先にし、なければ、最後に選んだ施設を出したままにする
  const facility = facilities[hovered ?? selected?.[selected.length - 1] ?? -1];
  return (
    <>
      {facility !== undefined && <Card text={facilityCard(facility, result, data.hasTime)} />}
      {mesh >= 0 && mesh < data.table.length && (
        <Card text={meshCard(data.table, base.nearest, mesh, facilitiesByKind)} />
      )}
    </>
  );
};

export const MapPanel = () => {
  const boxMode = useStudyStore((s) => s.boxMode);
  const hasBox = useStudyStore((s) => s.state.clauses.geo !== null);
  return (
    <section
      aria-label="地図"
      className={`relative min-h-0 min-w-0 ${boxMode ? "study-map-box" : ""}`}
    >
      {/* relative と overflow-hidden は、MapLibre が要素に付けるクラスと同じ指定である。
          開発時の StrictMode で地図を2回つなぐと、先の地図の片付けがそのクラスを外すので、こちらでも持つ */}
      <div ref={attachMapElement} className="relative size-full overflow-hidden" />
      <div className="absolute top-3 left-3 flex flex-col items-start gap-2">
        <MapLegend />
        <div className="flex flex-col items-start gap-1 rounded-8 bg-white p-2 shadow-2">
          <Button
            size="xs"
            variant={boxMode ? "solid-fill" : "outline"}
            aria-pressed={boxMode}
            onClick={() => study.setBoxMode(!boxMode)}
          >
            範囲で選ぶ
          </Button>
          <p className="text-oln-14N-100 text-solid-gray-600">
            {boxMode
              ? "地図をドラッグして、矩形を選ぶ"
              : hasBox
                ? "Shift + クリックで、矩形を外す"
                : "Shift + ドラッグでも選べる"}
          </p>
        </div>
      </div>
      <div className="pointer-events-none absolute top-3 right-3 flex flex-col items-end gap-2">
        <HoverCards />
      </div>
    </section>
  );
};
