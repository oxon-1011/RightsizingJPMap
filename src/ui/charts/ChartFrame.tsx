// グラフの枠。要素の大きさを測り、その中に SVG を1つ置く。
// 大きさは「1/16 rem」の単位で測り、viewBox に入れる。中の長さは、この単位の定数で書ける。
// ページは html の font-size で全体を拡大、縮小するので、単位で見た大きさは変わらず、描き直しは起きない。

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/** グラフを描く領域の大きさ。単位は 1/16 rem */
export type ChartBox = { readonly width: number; readonly height: number };

const quarter = (x: number): number => Math.round(x * 4) / 4;

const measure = (el: Element): ChartBox => {
  const rect = el.getBoundingClientRect();
  const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return {
    width: quarter((rect.width / rootPx) * 16),
    height: quarter((rect.height / rootPx) * 16),
  };
};

type ChartFrameProps = {
  /** 読み上げ用の名前 */
  readonly label: string;
  readonly children: (box: ChartBox) => ReactNode;
};

export const ChartFrame = ({ label, children }: ChartFrameProps) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<ChartBox | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const update = (): void => {
      const next = measure(el);
      setBox((prev) =>
        prev !== null && prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="chart size-full min-h-0 min-w-0">
      {box !== null && box.width > 0 && box.height > 0 && (
        <svg
          role="img"
          aria-label={label}
          className="block size-full"
          viewBox={`0 0 ${box.width} ${box.height}`}
        >
          {children(box)}
        </svg>
      )}
    </div>
  );
};
