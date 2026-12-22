// 地図の上に重ねる、左右の列の枠。縁のボタンで、列を画面の外へ滑らせて閉じ、また開く。
// 動きは study.css が .study-panel-left と .study-panel-right の transform で行う。

import type { ReactNode } from "react";
import { study, useStudyStore } from "../../app/study-20/instance";
import type { PanelSide } from "../../core/study-20/layout";

type SidePanelProps = {
  readonly side: PanelSide;
  /** 列の呼び名。ボタンの読み上げに使う */
  readonly name: string;
  readonly className: string;
  readonly children: ReactNode;
};

const HANDLE_CLASS: Readonly<Record<PanelSide, string>> = {
  left: "left-full rounded-r-8",
  right: "right-full rounded-l-8",
};

export const SidePanel = ({ side, name, className, children }: SidePanelProps) => {
  const open = useStudyStore((s) => s.panels[side]);
  const label = `${name}を${open ? "閉じる" : "開く"}`;
  const id = `study-panel-${side}`;
  return (
    <div className={`study-panel-${side} study-slide absolute inset-y-0 z-10`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        title={label}
        className={`absolute top-1/2 flex h-16 w-6 -translate-y-1/2 cursor-pointer items-center justify-center bg-white text-solid-gray-800 shadow-2 hover:bg-solid-gray-50 focus-visible:outline-2 focus-visible:outline-black ${HANDLE_CLASS[side]}`}
        onClick={() => study.setPanelOpen(side, !open)}
      >
        {/* 押したときに列が動く向きを指す。左の列を開いている間は左向き */}
        <svg
          aria-hidden={true}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`study-slide size-4 ${(side === "left") === open ? "" : "-scale-x-100"}`}
        >
          <path d="M7.5 3.5L3 8L7.5 12.5M13 3.5L8.5 8L13 12.5" />
        </svg>
      </button>
      {/* 閉じている間は、画面の外の入力にキーボードと読み上げが届かないようにする */}
      <div id={id} inert={!open} className={`relative size-full ${className}`}>
        {children}
      </div>
    </div>
  );
};
