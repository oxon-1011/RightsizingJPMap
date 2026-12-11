// ビンの境界に吸着するブラシ。d3-brush と React の橋渡しである。
// d3-brush は、空の <g> の中に自分で rect を作り、範囲をその要素に持つ。React は <g> を置くだけで、中身に触らない。
// 外で範囲が変わったとき（解除や、例のボタン）は、brush.move で合わせる。

import { type BrushBehavior, brush, brushX, type D3BrushEvent } from "d3-brush";
import { select } from "d3-selection";
import { useEffect, useEffectEvent, useRef } from "react";
import {
  type BinSelection,
  type BrushGrid,
  type PixelRect,
  rectToSelection,
  sameSelection,
  selectionToRect,
} from "./brush-math";

export type BinBrushProps = {
  /** 描く領域の大きさ。親の <g> の原点から測る */
  readonly width: number;
  readonly height: number;
  /** 横と縦のビンの数。横だけのブラシでは、ny は 1 にする */
  readonly nx: number;
  readonly ny: number;
  /** x は横だけ、xy は矩形 */
  readonly mode: "x" | "xy";
  readonly selection: BinSelection | null;
  readonly onChange: (selection: BinSelection | null) => void;
};

/** d3-brush の範囲。横だけのブラシは [左, 右]、矩形のブラシは [[左, 上], [右, 下]] */
type D3Selection = [number, number] | [[number, number], [number, number]];

type Mode = BinBrushProps["mode"];

const gridOf = (width: number, height: number, nx: number, ny: number, mode: Mode): BrushGrid => ({
  width,
  height,
  nx,
  ny,
  // 矩形のブラシは、グラフの縦軸に合わせて、下から上へ数える
  flipY: mode === "xy",
});

const toD3 = (selection: BinSelection | null, grid: BrushGrid, mode: Mode): D3Selection | null => {
  if (selection === null) return null;
  const [[x0, y0], [x1, y1]] = selectionToRect(selection, grid);
  return mode === "x"
    ? [x0, x1]
    : [
        [x0, y0],
        [x1, y1],
      ];
};

const fromD3 = (selection: D3Selection | null, grid: BrushGrid): BinSelection | null => {
  if (selection === null) return null;
  const [a, b] = selection;
  const rect: PixelRect =
    typeof a === "number" || typeof b === "number"
      ? [
          [Number(a), 0],
          [Number(b), grid.height],
        ]
      : [a, b];
  return rectToSelection(rect, grid);
};

export const BinBrush = (props: BinBrushProps) => {
  const { width, height, nx, ny, mode, selection } = props;
  const ref = useRef<SVGGElement | null>(null);
  const brushRef = useRef<BrushBehavior<unknown> | null>(null);
  /** 利用者がドラッグしている間は true。その間は、外からの範囲でブラシを動かさない */
  const dragging = useRef(false);
  /** 最後に外へ知らせた範囲。同じ範囲を続けて知らせないために持つ */
  const emitted = useRef<BinSelection | null>(null);
  const emit = useEffectEvent((next: BinSelection | null) => props.onChange(next));
  const latest = useEffectEvent(() => props.selection);

  // ブラシを作る。大きさかビンの数が変わったら作り直す
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const g = select<SVGGElement, unknown>(el);
    const grid = gridOf(width, height, nx, ny, mode);
    const behavior = (mode === "x" ? brushX<unknown>() : brush<unknown>())
      .extent([
        [0, 0],
        [width, height],
      ])
      .on("start brush end", (event: D3BrushEvent<unknown>) => {
        // brush.move で動かしたときは sourceEvent がない。利用者の操作だけを外に伝える
        if (event.sourceEvent === undefined || event.sourceEvent === null) return;
        dragging.current = event.type !== "end";
        // 押した瞬間（start）は、幅のない範囲が渡る。ビンに丸めると 1 ビンの選択になってしまうので、知らせない
        if (event.type === "start") return;
        const bins = fromD3(event.selection, grid);
        const changed = !sameSelection(bins, emitted.current);
        if (changed) {
          emitted.current = bins;
          emit(bins);
        }
        // ドラッグの間に外で範囲が変わっていたら（読み込みが終わって条件が外れたときなど）、離したときに外の範囲へ合わせる。
        // ドラッグの間は、下の処理が外からの範囲を受け付けないからである
        const outside = latest();
        const target =
          event.type === "end" && !changed && !sameSelection(outside, bins) ? outside : bins;
        emitted.current = target;
        // ドラッグの間も、枠をビンの境界に合わせる
        if (target !== null || bins !== null) g.call(behavior.move, toD3(target, grid, mode));
      });
    g.call(behavior);
    const initial = latest();
    emitted.current = initial;
    g.call(behavior.move, toD3(initial, grid, mode));
    brushRef.current = behavior;
    return () => {
      g.on(".brush", null);
      g.selectAll("*").remove();
      brushRef.current = null;
      // ドラッグの途中で作り直すと end が来ない。印を戻さないと、外からの範囲を受け付けなくなる
      dragging.current = false;
    };
  }, [width, height, nx, ny, mode]);

  // 外で範囲が変わったら、ブラシを合わせる。範囲の中身が同じなら、何もしない
  const key = selection === null ? "" : [...selection.x, ...selection.y].join(",");
  useEffect(() => {
    const el = ref.current;
    const behavior = brushRef.current;
    if (el === null || behavior === null || dragging.current) return;
    // key は、範囲の中身が変わったときにだけ、この処理を流すための値である
    const next = key === "" ? null : latest();
    emitted.current = next;
    const grid = gridOf(width, height, nx, ny, mode);
    select<SVGGElement, unknown>(el).call(behavior.move, toD3(next, grid, mode));
  }, [key, width, height, nx, ny, mode]);

  return <g ref={ref} className="chart-brush" />;
};
