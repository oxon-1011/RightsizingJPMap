// 検索で探したもの（施設か二次医療圏）。地図をそこへ動かし、印を付ける。条件（crossfilter.ts の Clauses）とは別のもので、集計には効かない。
// URL の # 以降にも載せる。`at=medical:施設の ID`、`at=fire:施設の ID`、`at=area:圏域の名前` の形である。
// 施設の番号は、データを書き出すたびに振り直されるので、URL には書かない。

import type { BBox } from "../data/schema";
import { hashValue, type MapPosition, withHashValue } from "../position/hash";
import { isFacilityKind } from "./data";
import type { MedicalArea, Position } from "./medical-area";
import type { FacilitiesByKind, FacilityRef } from "./mesh-table";

/** 探したもの。施設は、施設の表の番号で指す */
export type Focus = FacilityRef | { readonly kind: "area"; readonly name: string };

export type FocusSources = {
  readonly facilities: FacilitiesByKind;
  readonly areas: readonly MedicalArea[];
};

export const sameFocus = (a: Focus | null, b: Focus | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    (a.kind === "area"
      ? b.kind === "area" && a.name === b.name
      : b.kind === a.kind && a.idx === b.idx));

/**
 * URL に書く施設の ID の長さ。病院の ID は 13 桁以下でそのまま入る。
 * 消防の施設の ID は 64 文字のハッシュなので、先頭だけを使う。228 施設のデータで、重なりはない（2026-12-22）
 */
const ID_LENGTH = 13;
const shortId = (id: string): string => id.slice(0, ID_LENGTH);

const decode = (text: string): string | null => {
  try {
    return decodeURIComponent(text);
  } catch {
    // % のあとが文字の符号として正しくない
    return null;
  }
};

/** # 以降の名前の値が指すもの。値がない、形が違う、指すものがデータにない、のどれかなら null */
export const parseFocusHash = (
  hash: string,
  name: string,
  { facilities, areas }: FocusSources,
): Focus | null => {
  const value = hashValue(hash, name);
  const colon = value?.indexOf(":") ?? -1;
  if (value === null || colon < 0) return null;
  const kind = value.slice(0, colon);
  const id = decode(value.slice(colon + 1));
  if (kind === "area") {
    const area = areas.find((a) => a.name === id);
    return area === undefined ? null : { kind, name: area.name };
  }
  if (!isFacilityKind(kind)) return null;
  const facility = facilities[kind].find((f) => f.ids.some((own) => shortId(own) === id));
  return facility === undefined ? null : { kind, idx: facility.idx };
};

/** # 以降の、名前の値を focus に置き換えたものを返す。null なら取り除く。ほかの名前の値は変えない */
export const formatFocusHash = (
  hash: string,
  name: string,
  focus: Focus | null,
  facilities: FacilitiesByKind,
): string => {
  if (focus === null) return withHashValue(hash, name, null);
  if (focus.kind === "area") {
    return withHashValue(hash, name, `area:${encodeURIComponent(focus.name)}`);
  }
  const id = facilities[focus.kind][focus.idx]?.ids[0];
  return withHashValue(hash, name, id === undefined ? null : `${focus.kind}:${shortId(id)}`);
};

/** 地図を動かす先。施設は1点、圏域は範囲 */
export type Destination =
  | { readonly kind: "point"; readonly position: Position }
  | { readonly kind: "bounds"; readonly bounds: BBox };

export const destinationOf = (
  focus: Focus,
  { facilities, areas }: FocusSources,
): Destination | null => {
  if (focus.kind === "area") {
    const area = areas.find((a) => a.name === focus.name);
    return area === undefined ? null : { kind: "bounds", bounds: area.bounds };
  }
  const facility = facilities[focus.kind][focus.idx];
  return facility === undefined ? null : { kind: "point", position: [facility.lon, facility.lat] };
};

/** URL のズームの基準にする、地図の幅（画素） */
const BASE_WIDTH = 1920;

/**
 * 幅 width の地図のズームと、幅が BASE_WIDTH の地図で同じ範囲が映るズームとの差。
 * このページは、窓の大きさによらず同じ範囲を映す（io/study-map.ts の keepExtentOnResize）。
 * URL にも窓によらないズームを書き、別の大きさの窓で開いても同じ範囲が映るようにする。
 */
const zoomOffset = (width: number): number => Math.log2(width / BASE_WIDTH);

export const toBaseZoom = (position: MapPosition, width: number): MapPosition => ({
  ...position,
  zoom: position.zoom - zoomOffset(width),
});

export const fromBaseZoom = (position: MapPosition, width: number): MapPosition => ({
  ...position,
  zoom: position.zoom + zoomOffset(width),
});

/** 施設へ動かすときの、基準の幅でのズーム。見えている部分の幅が 15km ほどになる */
const FACILITY_BASE_ZOOM = 12;

export const facilityZoom = (width: number): number => FACILITY_BASE_ZOOM + zoomOffset(width);
