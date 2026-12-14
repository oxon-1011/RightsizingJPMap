// 検討ページ（study-20）の地図に重ねるもの。地図そのものは map.ts の startMap で作り、ここは次のことだけを扱う。
// - メッシュの塗り、施設の印、選んだ矩形の deck.gl のレイヤー
// - ドラッグでの矩形の選択（Shift + ドラッグと、「範囲で選ぶ」を押している間のドラッグ）

import { IconLayer, PolygonLayer } from "@deck.gl/layers";
import type { Rgba } from "../core/classify/color";
import type { MeshLayerSpec } from "../core/render/mesh";
import { err, ok, type Result } from "../core/result";
import type { GeoBox } from "../core/study-20/crossfilter";
import { FACILITY_KINDS, type FacilityKind } from "../core/study-20/data";
import { FACILITY_MARK_SIZE, type FacilityMarkUrls } from "../core/study-20/marks";
import type { FacilityRef } from "../core/study-20/mesh-table";
import { meshLayer } from "./deck-layers";
import type { MapError, MapHandle } from "./map";

/** 施設の印の deck.gl のレイヤーの ID。種類ごとに1つある */
const facilityLayerId = (kind: FacilityKind): string => `study-facilities-${kind}`;

/** レイヤーの ID から、施設の種類を引く。施設の印のレイヤーでなければ null。ポインタの知らせ（watchPointer）の feature.layerId に使う */
export const facilityKindOfLayer = (layerId: string): FacilityKind | null =>
  FACILITY_KINDS.find((kind) => facilityLayerId(kind) === layerId) ?? null;

const BOX_LAYER_ID = "study-box";

/** 施設の位置。経度、緯度の順 */
export type FacilityPoint = readonly [number, number];

/** 1つの種類の施設の印 */
export type FacilityMarks = {
  readonly kind: FacilityKind;
  /** 添字は施設の番号。選択だけを変えたときは、前と同じ配列を渡す */
  readonly points: readonly FacilityPoint[];
  readonly selected: readonly number[];
  /** ポインタを置いている施設。なければ null */
  readonly hovered: number | null;
  readonly icons: FacilityMarkUrls;
};

export type StudyLayers = {
  readonly mesh: MeshLayerSpec;
  /** メッシュの塗りの不透明度（0〜1） */
  readonly meshOpacity: number;
  /** 種類ごとの施設の印。あとのものを上に描く */
  readonly facilities: readonly FacilityMarks[];
  /** 選んだ矩形。なければ null */
  readonly box: GeoBox | null;
  /** 矩形の枠の色 */
  readonly boxColor: Rgba;
};

/** 印の大きさ（画素）。ふだん、選んだ施設、ポインタを置いた施設の順に大きくする */
const MARK_SIZE = { normal: 13, selected: 17, hovered: 20 } as const;

const facilityLayer = ({
  kind,
  points,
  selected,
  hovered,
  icons,
}: FacilityMarks): IconLayer<FacilityPoint> => {
  const chosen = new Set(selected);
  const key = `${selected.join(",")}|${hovered ?? ""}`;
  return new IconLayer<FacilityPoint>({
    id: facilityLayerId(kind),
    pickable: true,
    data: points,
    getPosition: ([lon, lat]) => [lon, lat],
    getIcon: (_, { index }) => ({
      url: chosen.has(index) ? icons.selected : icons.normal,
      width: FACILITY_MARK_SIZE,
      height: FACILITY_MARK_SIZE,
    }),
    getSize: (_, { index }) =>
      index === hovered
        ? MARK_SIZE.hovered
        : chosen.has(index)
          ? MARK_SIZE.selected
          : MARK_SIZE.normal,
    sizeUnits: "pixels",
    updateTriggers: { getIcon: key, getSize: key },
  });
};

const boxLayer = (box: GeoBox, accent: Rgba): PolygonLayer<readonly (readonly number[])[]> => {
  const [r, g, b] = accent;
  return new PolygonLayer<readonly (readonly number[])[]>({
    id: BOX_LAYER_ID,
    data: [
      [
        [box.west, box.south],
        [box.west, box.north],
        [box.east, box.north],
        [box.east, box.south],
      ],
    ],
    getPolygon: (ring) => ring.map(([lon = 0, lat = 0]) => [lon, lat]),
    getFillColor: [r, g, b, 20],
    getLineColor: [r, g, b, 255],
    getLineWidth: 1.5,
    lineWidthUnits: "pixels",
  });
};

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * 検討ページのレイヤーを差し替える。メッシュは背景地図の道路と地名の下に、矩形と施設の印はいちばん上に描く。
 * 条件や塗る変数だけを変えたときは、前と同じ geometry で色だけを変えた MeshLayerSpec を渡す（map.ts の setOverlayLayers と同じ）。
 */
export const setStudyLayers = (handle: MapHandle, layers: StudyLayers): Result<void, MapError> => {
  try {
    handle.overlay.setProps({
      layers: [
        meshLayer(layers.mesh, handle.insertBefore.choropleth, layers.meshOpacity),
        ...(layers.box === null ? [] : [boxLayer(layers.box, layers.boxColor)]),
        ...layers.facilities.map(facilityLayer),
      ],
    });
    return ok(undefined);
  } catch (e) {
    return err({ kind: "update-failed", message: messageOf(e) });
  }
};

/**
 * 施設の印を押したことを知らせる。返した関数で知らせるのをやめる。
 * 矩形を選ぶ操作（Shift を押している間と、isBoxMode が true を返す間。watchBoxSelect と同じ条件）のクリックは知らせない。
 * deck.gl は、ポインタのイベントから自分でクリックを判定するので、watchBoxSelect が mousedown を止めても、ここには届く。
 */
export const watchFacilityClick = (
  handle: MapHandle,
  isBoxMode: () => boolean,
  listener: (facility: FacilityRef) => void,
): (() => void) => {
  handle.overlay.setProps({
    onClick: (info, event) => {
      const source: unknown = event.srcEvent;
      const shift = source instanceof MouseEvent && source.shiftKey;
      if (shift || isBoxMode()) return;
      if (!info.picked || info.layer === null || info.layer === undefined || info.index < 0) return;
      const kind = facilityKindOfLayer(info.layer.id);
      if (kind !== null) listener({ kind, idx: info.index });
    },
  });
  return () => handle.overlay.setProps({ onClick: null });
};

/**
 * 地図を、北を上、真上からの向きに固定する。回転と傾きの操作を止める。
 * 矩形の選択は、画面の矩形の対角の2点を経緯度に直して使うので、地図が回っていると、見た目の矩形と合わなくなる。
 */
export const lockNorthUp = (handle: MapHandle): void => {
  const { map } = handle;
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();
  map.touchPitch.disable();
  map.keyboard.disableRotation();
};

/**
 * 地図の要素の大きさが変わっても、映っている範囲が変わらないように、ズームを合わせる。
 * 検討ページは、窓の大きさに合わせて枠ごと拡大、縮小するので、地図もそれに合わせる。
 * 返した関数で、合わせるのをやめる。
 */
export const keepExtentOnResize = (handle: MapHandle): (() => void) => {
  const { map } = handle;
  let width = map.getContainer().clientWidth;
  const onResize = (): void => {
    const next = map.getContainer().clientWidth;
    if (width > 0 && next > 0 && next !== width) {
      map.setZoom(map.getZoom() + Math.log2(next / width));
    }
    width = next;
  };
  map.on("resize", onResize);
  return () => {
    map.off("resize", onResize);
  };
};

/** ドラッグとみなす、押した位置からの動き（画素）。これより小さければ、クリックとして扱う */
const DRAG_TOLERANCE = 3;

/**
 * 地図の上のドラッグで、矩形を選ばせる。Shift を押している間か、isEnabled が true を返す間のドラッグが対象である。
 * ドラッグの間は、動くたびに onChange に矩形を渡す。動かさずに離したとき（クリック）は、null を渡す。
 * 通常のドラッグは、地図のパンのままにする。MapLibre の矩形のズーム（Shift + ドラッグ）は止める。
 * 返した関数で、選ばせるのをやめる。
 *
 * MapLibre には、矩形のズームの終わりを自前の処理に渡すオプション（boxZoomEnd）がある。
 * 使わないのは、「範囲で選ぶ」の分のポインタの処理がどのみち要り、道を1つにするほうが短いからである。
 */
export const watchBoxSelect = (
  handle: MapHandle,
  isEnabled: () => boolean,
  onChange: (box: GeoBox | null) => void,
): (() => void) => {
  const { map } = handle;
  const container = map.getContainer();
  map.boxZoom.disable();

  /** ドラッグの途中で地図を片付けたときに、window に付けた監視を外すための関数 */
  let endDrag: (() => void) | null = null;

  const onDown = (down: MouseEvent): void => {
    if (down.button !== 0 || !(down.shiftKey || isEnabled())) return;
    // 地図のコントロール（ズームのボタンなど）の上では、選択を始めない
    if (down.target instanceof Element && down.target.closest(".maplibregl-ctrl") !== null) return;
    // MapLibre より先に受け取り、パンを始めさせない
    down.stopPropagation();
    down.preventDefault();
    const rect = container.getBoundingClientRect();
    const at = (event: MouseEvent) =>
      map.unproject([event.clientX - rect.left, event.clientY - rect.top]);
    const start = at(down);
    let moved = false;
    /** いちばん新しいポインタの位置。知らせるのは、1フレームに1回にする（知らせるたびに、集計と地図の塗りが流れる） */
    let latest: MouseEvent | null = null;
    let frame: number | null = null;
    const flush = (): void => {
      frame = null;
      if (latest === null) return;
      const end = at(latest);
      latest = null;
      onChange({
        west: Math.min(start.lng, end.lng),
        east: Math.max(start.lng, end.lng),
        south: Math.min(start.lat, end.lat),
        north: Math.max(start.lat, end.lat),
      });
    };
    const onMove = (move: MouseEvent): void => {
      const distance = Math.hypot(move.clientX - down.clientX, move.clientY - down.clientY);
      if (!moved && distance < DRAG_TOLERANCE) return;
      moved = true;
      latest = move;
      frame ??= requestAnimationFrame(flush);
    };
    const stop = (): void => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (frame !== null) cancelAnimationFrame(frame);
      endDrag = null;
    };
    const onUp = (): void => {
      stop();
      // 待っていた分を、離した位置で知らせる。動かしていなければ、クリックとして範囲を外す
      if (moved) flush();
      else onChange(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    endDrag = stop;
  };
  container.addEventListener("mousedown", onDown, { capture: true });
  return () => {
    endDrag?.();
    container.removeEventListener("mousedown", onDown, { capture: true });
    map.boxZoom.enable();
  };
};
