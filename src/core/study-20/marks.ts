// 地図に出す施設の印。種類を、色だけでなく形でも見分けられるようにする。
// 消防の施設は塗りつぶした丸、病院は白地に十字の四角である。
// 印は SVG の文字列で持つ。地図（deck.gl の IconLayer）と凡例が、同じ文字列を使う。

import type { FacilityKind } from "./data";

/** 施設の印の色。DADS の SolidGray の 900 */
export const FACILITY_HEX = "#1a1a1a";

/** 選んだ施設と、地図で選んだ矩形の色。DADS の Magenta の 700（地図の塗りに使っていない色） */
export const ACCENT_HEX = "#c000c0";

/** 印の SVG の1辺（画素）。地図には、これを縮めて描く */
export const FACILITY_MARK_SIZE = 64;

const SHAPES: Readonly<Record<FacilityKind, (color: string) => string>> = {
  // 白い縁を付けて、濃い色のメッシュの上でも見えるようにする
  fire: (color) =>
    `<circle cx="32" cy="32" r="21" fill="${color}" stroke="#ffffff" stroke-width="7"/>`,
  // 外側の白い縁、色の枠、白地、色の十字の順に重ねる。色の付く部分の幅を、丸とほぼ同じにする
  medical: (color) =>
    [
      '<rect x="9" y="9" width="46" height="46" rx="9" fill="#ffffff"/>',
      `<rect x="13" y="13" width="38" height="38" rx="6" fill="${color}"/>`,
      '<rect x="18" y="18" width="28" height="28" rx="2" fill="#ffffff"/>',
      `<rect x="28" y="21" width="8" height="22" fill="${color}"/>`,
      `<rect x="21" y="28" width="22" height="8" fill="${color}"/>`,
    ].join(""),
};

/** 施設の印の SVG。color は「#rrggbb」の形で渡す */
export const facilityMarkSvg = (kind: FacilityKind, color: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${FACILITY_MARK_SIZE}" height="${FACILITY_MARK_SIZE}" viewBox="0 0 ${FACILITY_MARK_SIZE} ${FACILITY_MARK_SIZE}">${SHAPES[kind](color)}</svg>`;

/** SVG の文字列を、画像の URL（data URL）にする */
export const svgDataUrl = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** 施設の印の画像の URL。normal はふだんの印、selected は選んだ施設の印 */
export type FacilityMarkUrls = { readonly normal: string; readonly selected: string };

export const FACILITY_MARK_URLS: Readonly<Record<FacilityKind, FacilityMarkUrls>> = {
  fire: {
    normal: svgDataUrl(facilityMarkSvg("fire", FACILITY_HEX)),
    selected: svgDataUrl(facilityMarkSvg("fire", ACCENT_HEX)),
  },
  medical: {
    normal: svgDataUrl(facilityMarkSvg("medical", FACILITY_HEX)),
    selected: svgDataUrl(facilityMarkSvg("medical", ACCENT_HEX)),
  },
};
