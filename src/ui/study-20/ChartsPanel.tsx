// 右の列。いちばん上に集計値、その下に変数ごとのヒストグラム、2つの変数の濃淡の図、施設ごとの棒を置く。

import type { ReactNode } from "react";
import { study, useStudyHover, useStudyStore } from "../../app/study-20/instance";
import { FACILITY_KIND_NOUNS, type FacilityKind } from "../../core/study-20/data";
import { toggleFacility, withRange, withScatter, withSettings } from "../../core/study-20/state";
import {
  AXIS_TICKS,
  formatPeople,
  isVarKey,
  VAR_KEYS,
  VARS,
  type VarKey,
  valuePosition,
  varLabel,
  varShortLabel,
} from "../../core/study-20/vars";
import { Heatmap } from "../charts/Heatmap";
import { Histogram } from "../charts/Histogram";
import { RankBars } from "../charts/RankBars";
import { formatCount, kpis, markerAt, rankRows } from "./view";

/** 施設ごとの棒に並べる行の数 */
const RANK_LIMIT = 8;

const NO_TIME_TEXT = "到達時間のデータがない";

type PanelProps = {
  readonly title: string;
  /** 見出しの右に置く注記や入力 */
  readonly aside?: ReactNode;
  readonly children: ReactNode;
};

const Panel = ({ title, aside, children }: PanelProps) => (
  <section className="flex min-h-0 min-w-0 flex-col gap-1 rounded-8 bg-white p-2">
    {/* 見出しと添え書きが1行に収まらないときは、添え書きを次の行に送る */}
    <header className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h2 className="min-w-0 truncate text-dns-14B-130 text-solid-gray-800">{title}</h2>
      {aside}
    </header>
    <div className="min-h-0 flex-1">{children}</div>
  </section>
);

const Kpis = () => {
  const result = useStudyStore((s) => s.result);
  const hasTime = useStudyStore((s) => s.data?.hasTime ?? false);
  const thresholdMin = useStudyStore((s) => s.state.settings.thresholdMin);
  const facilityKind = useStudyStore((s) => s.state.settings.facilityKind);
  const year = useStudyStore((s) => s.loaded?.year ?? null);
  if (result === null) return null;
  return (
    <ul className="grid grid-cols-3 gap-2">
      {kpis(result, thresholdMin, hasTime, facilityKind).map((kpi) => (
        <li key={kpi.label} className="flex flex-col gap-1 rounded-8 bg-white p-2">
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

type VarHistogramProps = { readonly varKey: VarKey };

const VarHistogram = ({ varKey }: VarHistogramProps) => {
  const data = useStudyStore((s) => s.data);
  const result = useStudyStore((s) => s.result);
  const selection = useStudyStore((s) => s.state.clauses.ranges[varKey]);
  const weightByPop = useStudyStore((s) => s.state.settings.weightByPop);
  const thresholdMin = useStudyStore((s) => s.state.settings.thresholdMin);
  const facilityKind = useStudyStore((s) => s.state.settings.facilityKind);
  const hoverMesh = useStudyHover((s) => s.mesh);
  if (data === null || result === null) return null;
  const def = VARS[varKey];
  const label = varLabel(varKey, facilityKind);
  const { all, pass, missing } = result.hist[varKey];
  const empty = varKey === "time" && !data.hasTime;
  return (
    <Panel
      title={`${label}（${def.unit}）`}
      aside={
        missing > 0 &&
        !empty && (
          <p className="shrink-0 text-oln-14N-100 text-solid-gray-600">
            値なし {formatCount(missing)} メッシュ
          </p>
        )
      }
    >
      <Histogram
        label={`${label}のヒストグラム`}
        all={empty ? [] : all}
        pass={empty ? [] : pass}
        selection={selection}
        onSelect={(range) =>
          study.update((s) => ({ ...s, clauses: withRange(s.clauses, varKey, range) }))
        }
        xTicks={AXIS_TICKS[varKey]}
        formatY={weightByPop ? formatPeople : formatCount}
        marker={markerAt(data.table, varKey, hoverMesh)}
        refLine={
          varKey === "time" && !empty
            ? { at: valuePosition(def, thresholdMin), label: `${thresholdMin} 分` }
            : null
        }
        emptyText={NO_TIME_TEXT}
      />
    </Panel>
  );
};

type AxisSelectProps = {
  readonly label: string;
  readonly facilityKind: FacilityKind;
  readonly value: VarKey;
  /** もう一方の軸の変数。同じ変数は選ばせない */
  readonly other: VarKey;
  readonly onChange: (key: VarKey) => void;
};

const AxisSelect = ({ label, facilityKind, value, other, onChange }: AxisSelectProps) => (
  <label className="flex min-w-0 items-center gap-1 text-oln-14N-100 text-solid-gray-600">
    {label}
    <select
      className="min-w-0 rounded-4 border border-solid-gray-600 bg-white px-1 py-0.5 text-oln-14N-100 text-solid-gray-800"
      value={value}
      onChange={(e) => {
        const key = e.currentTarget.value;
        if (isVarKey(key)) onChange(key);
      }}
    >
      {VAR_KEYS.filter((key) => key !== other).map((key) => (
        <option key={key} value={key}>
          {varShortLabel(key, facilityKind)}
        </option>
      ))}
    </select>
  </label>
);

const Scatter = () => {
  const data = useStudyStore((s) => s.data);
  const result = useStudyStore((s) => s.result);
  const selection = useStudyStore((s) => s.state.clauses.scatter);
  const scatterX = useStudyStore((s) => s.state.settings.scatterX);
  const scatterY = useStudyStore((s) => s.state.settings.scatterY);
  const facilityKind = useStudyStore((s) => s.state.settings.facilityKind);
  const hoverMesh = useStudyHover((s) => s.mesh);
  if (data === null || result === null) return null;
  const x = VARS[scatterX];
  const y = VARS[scatterY];
  const empty = !data.hasTime && (scatterX === "time" || scatterY === "time");
  const markerX = markerAt(data.table, scatterX, hoverMesh);
  const markerY = markerAt(data.table, scatterY, hoverMesh);
  return (
    <Panel
      title="組み合わせ"
      aside={
        <div className="flex shrink-0 gap-2">
          <AxisSelect
            label="横"
            facilityKind={facilityKind}
            value={scatterX}
            other={scatterY}
            onChange={(key) => study.update((s) => withSettings(s, { scatterX: key }))}
          />
          <AxisSelect
            label="縦"
            facilityKind={facilityKind}
            value={scatterY}
            other={scatterX}
            onChange={(key) => study.update((s) => withSettings(s, { scatterY: key }))}
          />
        </div>
      }
    >
      <Heatmap
        label={`${varLabel(scatterX, facilityKind)}と${varLabel(scatterY, facilityKind)}の組み合わせ`}
        nx={x.bins}
        ny={y.bins}
        all={empty ? [] : result.scatter.all}
        pass={empty ? [] : result.scatter.pass}
        selection={selection}
        onSelect={(next) => study.update((s) => ({ ...s, clauses: withScatter(s.clauses, next) }))}
        xTicks={AXIS_TICKS[scatterX]}
        yTicks={AXIS_TICKS[scatterY]}
        marker={markerX !== null && markerY !== null ? { x: markerX, y: markerY } : null}
        emptyText={NO_TIME_TEXT}
      />
    </Panel>
  );
};

const FacilityRank = () => {
  const data = useStudyStore((s) => s.data);
  const result = useStudyStore((s) => s.result);
  const facilities = useStudyStore((s) => s.facilities);
  const selected = useStudyStore((s) => s.state.clauses.facilities);
  const facilityKind = useStudyStore((s) => s.state.settings.facilityKind);
  if (data === null || result === null) return null;
  const title = `最寄りの${FACILITY_KIND_NOUNS[facilityKind]}ごとの人口`;
  return (
    <Panel
      title={title}
      aside={<p className="shrink-0 text-oln-14N-100 text-solid-gray-600">上位 {RANK_LIMIT}</p>}
    >
      {data.hasTime ? (
        <RankBars
          label={title}
          rows={rankRows(facilities, result, selected ?? [], RANK_LIMIT)}
          onToggle={(idx) =>
            study.update((s) => ({ ...s, clauses: toggleFacility(s.clauses, idx) }))
          }
          onHover={study.setHoverFacility}
          format={formatPeople}
        />
      ) : (
        <p className="text-dns-14N-130 text-solid-gray-600">{NO_TIME_TEXT}</p>
      )}
    </Panel>
  );
};

/** グラフの読み方。薄い色と濃い色の意味と、数えているものを、グラフの上に1回だけ書く */
const ChartLegend = () => {
  const weightByPop = useStudyStore((s) => s.state.settings.weightByPop);
  return (
    <p className="flex flex-wrap items-center gap-x-3 px-1 text-oln-14N-100 text-solid-gray-600">
      <span className="flex items-center gap-1">
        <span className="size-3 bg-blue-200" aria-hidden={true} />
        対象のメッシュの全体
      </span>
      <span className="flex items-center gap-1">
        <span className="size-3 bg-blue-900" aria-hidden={true} />
        ほかのグラフと地図の条件を満たす分
      </span>
      <span>数えているもの：{weightByPop ? "人口（人）" : "メッシュの数"}</span>
    </p>
  );
};

export const ChartsPanel = () => (
  <div className="grid min-h-0 min-w-0 grid-rows-[auto_auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] gap-2 p-2">
    <Kpis />
    <ChartLegend />
    <div className="grid min-h-0 grid-cols-2 gap-2">
      <VarHistogram varKey="time" />
      <VarHistogram varKey="pop" />
    </div>
    <div className="grid min-h-0 grid-cols-2 gap-2">
      <VarHistogram varKey="change" />
      <VarHistogram varKey="aging" />
    </div>
    <div className="grid min-h-0 grid-cols-2 gap-2">
      <Scatter />
      <FacilityRank />
    </div>
  </div>
);
