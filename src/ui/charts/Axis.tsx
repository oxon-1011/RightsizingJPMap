// 軸。目盛りの位置と文字を受け取り、線と文字を並べるだけである。

/** 目盛り。at は軸の上の位置（描く領域の座標）、label は書く文字 */
export type AxisTickMark = { readonly at: number; readonly label: string };

const TICK_LENGTH = 3;
export const AXIS_FONT_SIZE = 10;

type AxisBottomProps = {
  /** 軸を置く高さ（描く領域の下端） */
  readonly top: number;
  readonly width: number;
  readonly ticks: readonly AxisTickMark[];
};

export const AxisBottom = ({ top, width, ticks }: AxisBottomProps) => (
  <g className="chart-axis" transform={`translate(0,${top})`}>
    <line x2={width} />
    {ticks.map((tick) => (
      <g key={tick.at} transform={`translate(${tick.at},0)`}>
        <line y2={TICK_LENGTH} />
        <text y={TICK_LENGTH + AXIS_FONT_SIZE} fontSize={AXIS_FONT_SIZE} textAnchor="middle">
          {tick.label}
        </text>
      </g>
    ))}
  </g>
);

type AxisLeftProps = {
  readonly ticks: readonly AxisTickMark[];
  /** 縦の軸の線と、目盛りの短い線を引くか。ヒストグラムは、横の目盛りの線があるので引かない */
  readonly line?: { readonly height: number };
};

export const AxisLeft = ({ ticks, line }: AxisLeftProps) => (
  <g className="chart-axis">
    {line !== undefined && <line y2={line.height} />}
    {ticks.map((tick) => (
      <g key={tick.at} transform={`translate(0,${tick.at})`}>
        {line !== undefined && <line x2={-TICK_LENGTH} />}
        <text
          x={-TICK_LENGTH - 2}
          fontSize={AXIS_FONT_SIZE}
          textAnchor="end"
          dominantBaseline="central"
        >
          {tick.label}
        </text>
      </g>
    ))}
  </g>
);
