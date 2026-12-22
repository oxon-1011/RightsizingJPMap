// 項目ごとの横棒。上から順に並べて描くだけで、並べ替えや条件は知らない。行の高さは固定で、入りきらない行は縦にスクロールして見る。
// 薄い棒が all、濃い棒が pass。行を押すと onToggle を、ポインタを置くと onHover を呼ぶ。

import { scaleBand, scaleLinear } from "d3-scale";
import { useId, useLayoutEffect, useRef } from "react";
import { type ChartBox, ChartFrame } from "./ChartFrame";

export type RankRow = {
  readonly key: number;
  readonly label: string;
  readonly all: number;
  readonly pass: number;
  readonly selected: boolean;
};

export type RankBarsProps = {
  readonly label: string;
  /** 上から描く順 */
  readonly rows: readonly RankRow[];
  readonly onToggle: (key: number) => void;
  /** ポインタが行に入ったら key を、出たら null を渡す */
  readonly onHover: (key: number | null) => void;
  readonly format: (value: number) => string;
  /** 見えるところまでスクロールする行の key。この値か、その行の順位が変わったときに効く。なければ null */
  readonly reveal: number | null;
};

/** 1行の高さ。単位は 1/16 rem */
const ROW_HEIGHT = 23;

/** 値を書く欄の幅 */
const VALUE_WIDTH = 78;

const Body = (props: RankBarsProps & { readonly box: ChartBox }) => {
  const { rows, box } = props;
  const clipId = useId();
  const band = scaleBand<number>()
    .domain(rows.map((row) => row.key))
    .range([0, box.height])
    .paddingInner(0.12);
  const max = Math.max(1, ...rows.map((row) => row.all));
  const x = scaleLinear().domain([0, max]).range([0, box.width]);
  const anySelected = rows.some((row) => row.selected);
  const rowHeight = band.bandwidth();
  const barHeight = Math.min(5, rowHeight * 0.3);
  const fontSize = Math.min(10.5, rowHeight * 0.62);
  return (
    <g>
      <clipPath id={clipId}>
        <rect width={box.width - VALUE_WIDTH} height={box.height} />
      </clipPath>
      {rows.map((row) => (
        // biome-ignore lint/a11y/useSemanticElements: SVG の中に button の要素は置けない
        <g
          key={row.key}
          className={row.selected ? "chart-rank-row chart-rank-selected" : "chart-rank-row"}
          transform={`translate(0,${band(row.key) ?? 0})`}
          role="button"
          tabIndex={0}
          aria-pressed={row.selected}
          onClick={() => props.onToggle(row.key)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            props.onToggle(row.key);
          }}
          onPointerEnter={() => props.onHover(row.key)}
          onPointerLeave={() => props.onHover(null)}
        >
          <rect className="chart-rank-hit" width={box.width} height={rowHeight} rx={2} />
          <text
            className="chart-rank-label"
            x={2}
            y={fontSize}
            fontSize={fontSize}
            clipPath={`url(#${clipId})`}
          >
            {row.label}
          </text>
          <text
            className="chart-rank-value"
            x={box.width - 2}
            y={fontSize}
            fontSize={fontSize}
            textAnchor="end"
          >
            {props.format(row.pass)}
            <tspan className="chart-rank-total"> / {props.format(row.all)}</tspan>
          </text>
          <rect
            className="chart-bar-all"
            y={rowHeight - barHeight}
            width={x(row.all)}
            height={barHeight}
          />
          <rect
            className={anySelected && !row.selected ? "chart-bar-off" : "chart-bar-pass"}
            y={rowHeight - barHeight}
            width={x(row.pass)}
            height={barHeight}
          />
        </g>
      ))}
    </g>
  );
};

export const RankBars = (props: RankBarsProps) => {
  const { rows, reveal } = props;
  const ref = useRef<HTMLDivElement | null>(null);
  const index = rows.findIndex((row) => row.key === reveal);
  const count = rows.length;
  // 地図の印から選んだ項目や、条件を変えて順位の動いた項目の行を見せる。
  // scrollIntoView は、外側の要素までスクロールさせるので使わない
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || reveal === null || index < 0) return;
    const height = el.scrollHeight / count;
    const top = index * height;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + height > el.scrollTop + el.clientHeight)
      el.scrollTop = top + height - el.clientHeight;
  }, [reveal, index, count]);
  return (
    <div ref={ref} className="chart-rank-scroll size-full overflow-y-auto overscroll-contain">
      <div style={{ height: `${(rows.length * ROW_HEIGHT) / 16}rem` }}>
        <ChartFrame label={props.label}>{(box) => <Body {...props} box={box} />}</ChartFrame>
      </div>
    </div>
  );
};
