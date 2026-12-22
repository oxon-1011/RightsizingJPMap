// 検討ページの左右の列の開閉。列は、枠いっぱいに敷いた地図の上に重ねる。
// 地図の要素の大きさは変えず、列に隠れる幅を地図の余白（padding）として渡す。
// 開閉のたびに地図を作り直さずに済み、列の動きと地図の動きを同じ速さで揃えられる。

export const PANEL_SIDES = ["left", "right"] as const;
export type PanelSide = (typeof PANEL_SIDES)[number];

/** 列ごとに、開いていれば true */
export type Panels = Readonly<Record<PanelSide, boolean>>;

export const PANELS_OPEN: Panels = { left: true, right: true };

/** 枠の幅に占める、開いた列の幅の割合。残りの半分に地図が見える */
export const PANEL_SHARE: Readonly<Record<PanelSide, number>> = { left: 1 / 6, right: 1 / 3 };

/** 開閉にかける時間（ミリ秒） */
export const PANEL_MS = 420;

/** 開閉の動きの緩急。はじめに速く動き、止まる手前でゆっくりになる */
export const panelEasing = (t: number): number => 1 - (1 - t) ** 3;

/** panelEasing と同じ曲線の CSS での書き方。制御点の x が 1/3 と 2/3 のとき、x は t に等しい */
export const PANEL_EASING_CSS = "cubic-bezier(0.333333, 1, 0.666667, 1)";

/** 地図の余白（画素） */
export type MapPadding = {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
};

/** 開いている列に隠れる幅を、地図の余白にする。width は地図の要素の幅（画素） */
export const mapPaddingOf = (panels: Panels, width: number): MapPadding => ({
  top: 0,
  right: panels.right ? width * PANEL_SHARE.right : 0,
  bottom: 0,
  left: panels.left ? width * PANEL_SHARE.left : 0,
});
