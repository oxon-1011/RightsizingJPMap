// 2つの変数のビンの濃淡（散布図の代わり）。集計済みの nx × ny のビンを描くだけで、条件や変数の定義は知らない。
// グレーが all、色が pass。選んだ矩形の外の pass は、濃いグレーにする。
// 濃さは、all と pass で同じ尺度（all の最大）で決める。絞り込んで数が減ったビンが、濃く見えないようにするためである。

import { AXIS_FONT_SIZE, AxisBottom, AxisLeft } from "./Axis";
import { BinBrush } from "./BinBrush";
import type { BinSelection } from "./brush-math";
import { type ChartBox, ChartFrame } from "./ChartFrame";
import type { BinTick } from "./Histogram";

export type HeatmapProps = {
  readonly label: string;
  readonly nx: number;
  readonly ny: number;
  /** ビンごとの値。y × nx + x の順で、y は下から数える。全体 */
  readonly all: ArrayLike<number>;
  /** ビンごとの値。強調する分 */
  readonly pass: ArrayLike<number>;
  readonly selection: BinSelection | null;
  readonly onSelect: (selection: BinSelection | null) => void;
  readonly xTicks: readonly BinTick[];
  readonly yTicks: readonly BinTick[];
  /** 印を付ける位置（ビンの単位）。なければ null */
  readonly marker: { readonly x: number; readonly y: number } | null;
  readonly emptyText: string;
};

const MARGIN = { top: 8, right: 8, bottom: 16, left: 34 };

/** 濃さの段の数 */
export const HEAT_LEVELS = 5;

/** 値を濃さの段（1 から HEAT_LEVELS）にする。0 は描かない。少ないビンも見えるように、平方根で決める */
const levelOf = (value: number, max: number): number =>
  value <= 0 || max <= 0 ? 0 : Math.max(1, Math.ceil(Math.sqrt(value / max) * HEAT_LEVELS));

const round2 = (x: number): number => Math.round(x * 100) / 100;

type CellPath = { readonly group: string; readonly level: number; readonly d: string };

/** 同じ組と同じ濃さのビンを、1つの path にまとめる。ビンの数だけ rect を作らないためである */
const cellPaths = (
  values: ArrayLike<number>,
  max: number,
  grid: { nx: number; ny: number; width: number; height: number },
  groupOf: (x: number, y: number) => string,
): readonly CellPath[] => {
  const cellWidth = grid.width / grid.nx;
  const cellHeight = grid.height / grid.ny;
  const paths = new Map<string, { group: string; level: number; d: string }>();
  for (let j = 0; j < grid.ny; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const level = levelOf(values[j * grid.nx + i] ?? 0, max);
      if (level === 0) continue;
      const group = groupOf(i, j);
      const key = `${group}-${level}`;
      const entry = paths.get(key) ?? { group, level, d: "" };
      const left = round2(i * cellWidth);
      const top = round2(grid.height - (j + 1) * cellHeight);
      entry.d += `M${left},${top}h${round2(cellWidth)}v${round2(cellHeight)}h${round2(-cellWidth)}z`;
      paths.set(key, entry);
    }
  }
  return [...paths.values()];
};

const Body = (props: HeatmapProps & { readonly box: ChartBox }) => {
  const { nx, ny, all, pass, selection, box } = props;
  const width = Math.max(1, box.width - MARGIN.left - MARGIN.right);
  const height = Math.max(1, box.height - MARGIN.top - MARGIN.bottom);
  let max = 0;
  for (let i = 0; i < all.length; i++) max = Math.max(max, all[i] ?? 0);
  if (max <= 0) {
    return (
      <text
        className="chart-empty"
        x={box.width / 2}
        y={box.height / 2}
        fontSize={AXIS_FONT_SIZE + 1}
        textAnchor="middle"
      >
        {props.emptyText}
      </text>
    );
  }
  const grid = { nx, ny, width, height };
  const inside = (i: number, j: number): boolean =>
    selection === null ||
    (i >= selection.x[0] && i <= selection.x[1] && j >= selection.y[0] && j <= selection.y[1]);
  // 条件を満たす分があるビンでは、全体の色を描かない。半透明の色が重なって、濃さが比べられなくなるからである
  const allOnly = Array.from(all, (value, i) => ((pass[i] ?? 0) > 0 ? 0 : value));
  const allCells = cellPaths(allOnly, max, grid, () => "all");
  const passCells = cellPaths(pass, max, grid, (i, j) => (inside(i, j) ? "pass" : "off"));
  const xAt = (at: number): number => (at / nx) * width;
  const yAt = (at: number): number => height - (at / ny) * height;
  return (
    <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
      <rect className="chart-heat-frame" width={width} height={height} />
      {[...allCells, ...passCells].map((cell) => (
        <path
          key={`${cell.group}-${cell.level}`}
          className={`chart-heat-${cell.group}`}
          d={cell.d}
          fillOpacity={cell.level / HEAT_LEVELS}
        />
      ))}
      <AxisLeft
        line={{ height }}
        ticks={props.yTicks.map((tick) => ({ at: yAt(tick.at), label: tick.label }))}
      />
      <AxisBottom
        top={height}
        width={width}
        ticks={props.xTicks.map((tick) => ({ at: xAt(tick.at), label: tick.label }))}
      />
      <BinBrush
        width={width}
        height={height}
        nx={nx}
        ny={ny}
        mode="xy"
        selection={selection}
        onChange={props.onSelect}
      />
      {props.marker !== null && (
        <circle
          className="chart-marker-ring"
          cx={xAt(props.marker.x)}
          cy={yAt(props.marker.y)}
          r={4}
        />
      )}
    </g>
  );
};

export const Heatmap = (props: HeatmapProps) => (
  <ChartFrame label={props.label}>{(box) => <Body {...props} box={box} />}</ChartFrame>
);
