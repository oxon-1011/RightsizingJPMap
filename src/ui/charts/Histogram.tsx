// ヒストグラム。集計済みのビンを描くだけで、条件や変数の定義は知らない。
// 薄い棒が all、濃い棒が pass。選んだ範囲の外の pass は、グレーにする。

import { scaleLinear } from "d3-scale";
import { AXIS_FONT_SIZE, AxisBottom, AxisLeft } from "./Axis";
import { BinBrush } from "./BinBrush";
import type { BinRange } from "./brush-math";
import { type ChartBox, ChartFrame } from "./ChartFrame";

/** 横の軸の目盛り。at はビンの単位での位置（0 が左端、ビンの数が右端） */
export type BinTick = { readonly at: number; readonly label: string };

export type HistogramProps = {
  /** 読み上げ用の名前 */
  readonly label: string;
  /** ビンごとの値。全体（薄い棒） */
  readonly all: ArrayLike<number>;
  /** ビンごとの値。強調する分（濃い棒）。長さは all と同じ */
  readonly pass: ArrayLike<number>;
  readonly selection: BinRange | null;
  readonly onSelect: (selection: BinRange | null) => void;
  readonly xTicks: readonly BinTick[];
  readonly formatY: (value: number) => string;
  /** 印を付ける位置（ビンの単位）。なければ null */
  readonly marker: number | null;
  /** 縦の線を引く位置（ビンの単位）と、その名前。なければ null */
  readonly refLine: BinTick | null;
  /** 値が1つもないときに、棒の代わりに出す文 */
  readonly emptyText: string;
};

const MARGIN = { top: 10, right: 8, bottom: 16, left: 34 };
const BAR_GAP = 0.6;

const maxOf = (values: ArrayLike<number>): number => {
  let max = 0;
  for (let i = 0; i < values.length; i++) max = Math.max(max, values[i] ?? 0);
  return max;
};

const Body = (props: HistogramProps & { readonly box: ChartBox }) => {
  const { all, pass, selection, box } = props;
  const width = Math.max(1, box.width - MARGIN.left - MARGIN.right);
  const height = Math.max(1, box.height - MARGIN.top - MARGIN.bottom);
  const count = all.length;
  const top = maxOf(all);
  if (top <= 0) {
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
  const x = scaleLinear().domain([0, count]).range([0, width]);
  const y = scaleLinear().domain([0, top]).range([height, 0]).nice(3);
  const yTicks = y.ticks(3);
  const barWidth = width / count - BAR_GAP;
  const bars = (values: ArrayLike<number>, className: (bin: number) => string) =>
    Array.from({ length: count }, (_, bin) => {
      const value = values[bin] ?? 0;
      if (value <= 0) return null;
      const barTop = y(value);
      return (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: ビンの番号が、そのまま棒の識別になる
          key={bin}
          className={className(bin)}
          x={x(bin) + BAR_GAP / 2}
          y={barTop}
          width={barWidth}
          height={height - barTop}
        />
      );
    });
  const inSelection = (bin: number): boolean =>
    selection === null || (bin >= selection[0] && bin <= selection[1]);
  return (
    <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
      {yTicks.map((tick) => (
        <line key={tick} className="chart-grid" x2={width} y1={y(tick)} y2={y(tick)} />
      ))}
      {bars(all, () => "chart-bar-all")}
      {bars(pass, (bin) => (inSelection(bin) ? "chart-bar-pass" : "chart-bar-off"))}
      <AxisLeft ticks={yTicks.map((tick) => ({ at: y(tick), label: props.formatY(tick) }))} />
      <AxisBottom
        top={height}
        width={width}
        ticks={props.xTicks.map((tick) => ({ at: x(tick.at), label: tick.label }))}
      />
      {props.refLine !== null && (
        <g className="chart-ref-line" transform={`translate(${x(props.refLine.at)},0)`}>
          <line y1={-5} y2={height} />
          <text x={3} y={-1} fontSize={AXIS_FONT_SIZE - 1}>
            {props.refLine.label}
          </text>
        </g>
      )}
      <BinBrush
        width={width}
        height={height}
        nx={count}
        ny={1}
        mode="x"
        selection={selection === null ? null : { x: selection, y: [0, 0] }}
        onChange={(next) => props.onSelect(next === null ? null : next.x)}
      />
      {props.marker !== null && (
        <g className="chart-marker" transform={`translate(${x(props.marker)},0)`}>
          <line y1={-2} y2={height} />
          <path d="M-3.5,-8h7l-3.5,5.5z" />
        </g>
      )}
    </g>
  );
};

export const Histogram = (props: HistogramProps) => (
  <ChartFrame label={props.label}>{(box) => <Body {...props} box={box} />}</ChartFrame>
);
