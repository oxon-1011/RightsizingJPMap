// 枠いっぱいの地図と、その上に重ねる凡例、矩形の選択の切り替え、ポインタの下のメッシュと施設のカードを置く。

import { study, useStudyHover, useStudyStore } from "../../app/study-20/instance";
import {
  CONDITION_SHORT_LABELS,
  FACILITY_KIND_NOUNS,
  FACILITY_KINDS,
  kindsOf,
} from "../../core/study-20/data";
import { FACILITY_MARK_URLS } from "../../core/study-20/marks";
import { colorVarsOf, withSettings } from "../../core/study-20/state";
import { isTimeVar, isVarKey, VARS } from "../../core/study-20/vars";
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
  const settings = useStudyStore((s) => s.state.settings);
  const hasTime = useStudyStore((s) => s.data?.hasTime ?? null);
  const { colorBy } = settings;
  const def = VARS[colorBy];
  return (
    <div className="flex w-(--year-width) flex-col gap-2 rounded-8 bg-white p-3 shadow-2">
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
        {colorVarsOf(settings).map((key) => (
          <option key={key} value={key} disabled={isTimeVar(key) && hasTime?.[key] === false}>
            {VARS[key].shortLabel}（{VARS[key].unit}）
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
      {/* 施設の印は、種類を形で見分ける。地図に出している種類だけを書く */}
      <ul className="flex flex-wrap gap-x-3 gap-y-1 border-solid-gray-200 border-t pt-2 text-oln-14N-100 text-solid-gray-600">
        {kindsOf(settings.timeMode).map((kind) => (
          <li key={kind} className="flex items-center gap-1">
            <img className="size-4 shrink-0" src={FACILITY_MARK_URLS[kind].normal} alt="" />
            {FACILITY_KIND_NOUNS[kind]}
            {kind === "medical" &&
              settings.condition !== "any" &&
              `（${CONDITION_SHORT_LABELS[settings.condition]}）`}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** ポインタを動かすたびに変わるので、ほかの部品と分けて、描き直しをここに閉じ込める */
const HoverCards = () => {
  const mesh = useStudyHover((s) => s.mesh);
  const hovered = useStudyHover((s) => s.facility);
  const data = useStudyStore((s) => s.data);
  const result = useStudyStore((s) => s.result);
  const facilitiesByKind = useStudyStore((s) => s.facilitiesByKind);
  const condition = useStudyStore((s) => s.state.settings.condition);
  const selected = useStudyStore((s) => s.state.clauses.facilities);
  const focus = useStudyStore((s) => s.focus);
  if (data === null || result === null) return null;
  // ポインタを置いている施設を出す。置いていなければ検索で探した施設を、それもなければ、種類ごとに、最後に選んだ施設を出したままにする
  const pointed = hovered ?? (focus !== null && focus.kind !== "area" ? focus : null);
  const refs =
    pointed !== null
      ? [pointed]
      : FACILITY_KINDS.flatMap((kind) => {
          const idx = selected[kind]?.at(-1);
          return idx === undefined ? [] : [{ kind, idx }];
        });
  return (
    <>
      {refs.map(({ kind, idx }) => {
        const facility = facilitiesByKind[kind][idx];
        return (
          facility !== undefined && (
            <Card
              key={`${kind}:${idx}`}
              text={facilityCard(facility, result, data.hasTime[kind])}
            />
          )
        );
      })}
      {mesh >= 0 && mesh < data.table.length && (
        <Card text={meshCard(data.table, mesh, facilitiesByKind, condition)} />
      )}
    </>
  );
};

export const MapPanel = () => {
  const boxMode = useStudyStore((s) => s.boxMode);
  const hasBox = useStudyStore((s) => s.state.clauses.geo !== null);
  return (
    <section aria-label="地図" className={`absolute inset-0 z-0 ${boxMode ? "study-map-box" : ""}`}>
      {/* relative と overflow-hidden は、MapLibre が要素に付けるクラスと同じ指定である。
          開発時の StrictMode で地図を2回つなぐと、先の地図の片付けがそのクラスを外すので、こちらでも持つ */}
      <div ref={attachMapElement} className="relative size-full overflow-hidden" />
      <div className="study-map-left study-slide absolute top-3 left-3 flex flex-col items-start gap-2">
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
      {/* 右の余白は、列の縁のボタンの幅より広く取る */}
      <div className="study-map-right study-slide pointer-events-none absolute top-3 right-9 flex flex-col items-end gap-2">
        <HoverCards />
      </div>
    </section>
  );
};
