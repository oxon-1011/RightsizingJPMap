// 検討ページ（study-20）の地図に重ねるもの。地図そのものは map.ts の startMap で作り、ここは次のことだけを扱う。
// - メッシュの塗り、施設の印、選んだ矩形の deck.gl のレイヤー
// - 二次医療圏の境界と名前の、MapLibre のレイヤー
// - 検索で探したもの（施設か圏域）の印と、そこへの地図の移動
// - ドラッグでの矩形の選択（Shift + ドラッグと、「範囲で選ぶ」を押している間のドラッグ）

import { IconLayer, PathLayer, PolygonLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Rgba } from "../core/classify/color";
import type { MapPosition } from "../core/position/hash";
import type { MeshLayerSpec } from "../core/render/mesh";
import { err, ok, type Result } from "../core/result";
import type { GeoBox } from "../core/study-20/crossfilter";
import { FACILITY_KINDS, type FacilityKind } from "../core/study-20/data";
import type { Destination } from "../core/study-20/focus";
import { type MapPadding, PANEL_MS, panelEasing } from "../core/study-20/layout";
import { FACILITY_MARK_SIZE, type FacilityMarkUrls } from "../core/study-20/marks";
import type { MedicalAreas, Position } from "../core/study-20/medical-area";
import type { FacilityRef } from "../core/study-20/mesh-table";
import { meshLayer } from "./deck-layers";
import { fitBBox, type MapError, type MapHandle } from "./map";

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
  /** 印を出さない施設の番号。番号が添字とずれないよう、points からは外さずに渡す */
  readonly hidden: ReadonlySet<number>;
  /** ポインタを置いている施設。なければ null */
  readonly hovered: number | null;
  readonly icons: FacilityMarkUrls;
};

/** 検索で探したものの印。施設は輪で囲み、圏域は外周を太い線でなぞる */
export type FocusMark =
  | {
      readonly kind: "facility";
      readonly point: FacilityPoint;
      /** 施設の印の画像の URL。見る時間や傷病の設定で印が出ていない施設でも、これを描く */
      readonly icon: string;
    }
  | { readonly kind: "area"; readonly outline: readonly (readonly Position[])[] };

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
  /** 検索で探したものの印。なければ null */
  readonly focus: FocusMark | null;
  readonly focusColor: Rgba;
};

/** 印の大きさ（画素）。ふだん、選んだ施設、ポインタを置いた施設の順に大きくする */
const MARK_SIZE = { normal: 13, selected: 17, hovered: 20 } as const;

const facilityLayer = ({
  kind,
  points,
  selected,
  hidden,
  hovered,
  icons,
}: FacilityMarks): IconLayer<FacilityPoint> => {
  const chosen = new Set(selected);
  const key = `${selected.join(",")}|${hovered ?? ""}|${[...hidden].join(",")}`;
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
      hidden.has(index)
        ? 0
        : index === hovered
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

const WHITE: Rgba = [255, 255, 255, 255];
/** 探した施設を囲む輪の半径（画素） */
const FOCUS_RADIUS = 18;

/** 探したものの印のレイヤー。濃い塗りの上でも見えるよう、白い線の上に色の線を重ねる。ポインタの操作は受けない */
const focusLayers = (mark: FocusMark, color: Rgba) => {
  const strokes = [
    { id: "casing", color: WHITE, width: 7 },
    { id: "line", color, width: 3 },
  ];
  if (mark.kind === "area") {
    return strokes.map(
      (stroke) =>
        new PathLayer<readonly Position[]>({
          id: `study-focus-area-${stroke.id}`,
          data: mark.outline,
          getPath: (line) => line.map(([lon, lat]): [number, number] => [lon, lat]),
          getColor: [...stroke.color],
          getWidth: stroke.width,
          widthUnits: "pixels",
          jointRounded: true,
          capRounded: true,
        }),
    );
  }
  const data = [mark.point];
  return [
    ...strokes.map(
      (stroke) =>
        new ScatterplotLayer<FacilityPoint>({
          id: `study-focus-ring-${stroke.id}`,
          data,
          getPosition: ([lon, lat]) => [lon, lat],
          getRadius: FOCUS_RADIUS,
          radiusUnits: "pixels",
          filled: false,
          stroked: true,
          getLineColor: [...stroke.color],
          getLineWidth: stroke.width,
          lineWidthUnits: "pixels",
        }),
    ),
    new IconLayer<FacilityPoint>({
      id: "study-focus-icon",
      data,
      getPosition: ([lon, lat]) => [lon, lat],
      getIcon: () => ({ url: mark.icon, width: FACILITY_MARK_SIZE, height: FACILITY_MARK_SIZE }),
      getSize: MARK_SIZE.hovered,
      sizeUnits: "pixels",
      updateTriggers: { getIcon: mark.icon },
    }),
  ];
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
        ...(layers.focus === null ? [] : focusLayers(layers.focus, layers.focusColor)),
      ],
    });
    return ok(undefined);
  } catch (e) {
    return err({ kind: "update-failed", message: messageOf(e) });
  }
};

const AREA_LINE_SOURCE_ID = "study-medical-area-lines";
const AREA_LABEL_SOURCE_ID = "study-medical-area-labels";
const AREA_CASING_LAYER_ID = "study-medical-area-casing";
const AREA_LINE_LAYER_ID = "study-medical-area-line";
const AREA_LABEL_LAYER_ID = "study-medical-area-label";
const AREA_LAYER_IDS = [AREA_CASING_LAYER_ID, AREA_LINE_LAYER_ID, AREA_LABEL_LAYER_ID] as const;

/** 境界の線と圏域の名前の色。DADS の SolidGray の 900。メッシュのどの配色とも重ならないように、無彩色にする */
const AREA_COLOR = "#1a1a1a";

/**
 * 二次医療圏の境界と名前を地図に足す。地図1つにつき1回だけ呼ぶ。
 * 線は、メッシュの塗りの上、地名の下に描く。濃い塗りの上でも見えるよう、白い縁を付ける。
 */
export const addMedicalAreas = (
  handle: MapHandle,
  { lines, areas }: MedicalAreas,
): Result<void, MapError> => {
  const { map } = handle;
  const before = handle.insertBefore.boundary;
  try {
    map.addSource(AREA_LINE_SOURCE_ID, {
      type: "geojson",
      data: {
        type: "Feature",
        properties: {},
        geometry: {
          type: "MultiLineString",
          coordinates: lines.map((line) => line.map(([lon, lat]) => [lon, lat])),
        },
      },
    });
    map.addSource(AREA_LABEL_SOURCE_ID, {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: areas.map(({ name, position: [lon, lat] }) => ({
          type: "Feature",
          properties: { name },
          geometry: { type: "Point", coordinates: [lon, lat] },
        })),
      },
    });
    const layout = { "line-join": "round", "line-cap": "round" } as const;
    map.addLayer(
      {
        id: AREA_CASING_LAYER_ID,
        type: "line",
        source: AREA_LINE_SOURCE_ID,
        layout,
        paint: { "line-color": "#ffffff", "line-width": 4, "line-opacity": 0.8 },
      },
      before,
    );
    map.addLayer(
      {
        id: AREA_LINE_LAYER_ID,
        type: "line",
        source: AREA_LINE_SOURCE_ID,
        layout,
        paint: { "line-color": AREA_COLOR, "line-width": 1.5 },
      },
      before,
    );
    map.addLayer({
      id: AREA_LABEL_LAYER_ID,
      type: "symbol",
      source: AREA_LABEL_SOURCE_ID,
      layout: {
        // 圏域の名前には市と同じもの（長野、松本など）があるので、「医療圏」を付けて見分ける
        "text-field": ["concat", ["get", "name"], "医療圏"],
        "text-font": ["Noto Sans JP", "sans-serif"],
        "text-size": 14,
        "text-allow-overlap": true,
      },
      paint: { "text-color": AREA_COLOR, "text-halo-color": "#ffffff", "text-halo-width": 2 },
    });
    return ok(undefined);
  } catch (e) {
    return err({ kind: "update-failed", message: messageOf(e) });
  }
};

/** 二次医療圏の境界と名前を、出すか隠す。まだ足していなければ、何もしない */
export const setMedicalAreasVisible = (
  { map }: MapHandle,
  visible: boolean,
): Result<void, MapError> => {
  try {
    for (const id of AREA_LAYER_IDS) {
      if (map.getLayer(id) !== undefined) {
        map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
    }
    return ok(undefined);
  } catch (e) {
    return err({ kind: "update-failed", message: messageOf(e) });
  }
};

/**
 * 地図のクリックを知らせる。施設の印の上なら、その施設を渡し、ほかの場所なら null を渡す。返した関数で知らせるのをやめる。
 * 矩形を選ぶ操作（Shift を押している間と、isBoxMode が true を返す間。watchBoxSelect と同じ条件）のクリックは知らせない。
 * deck.gl は、ポインタのイベントから自分でクリックを判定するので、watchBoxSelect が mousedown を止めても、ここには届く。
 */
export const watchMapClick = (
  handle: MapHandle,
  isBoxMode: () => boolean,
  listener: (facility: FacilityRef | null) => void,
): (() => void) => {
  handle.overlay.setProps({
    onClick: (info, event) => {
      const source: unknown = event.srcEvent;
      const shift = source instanceof MouseEvent && source.shiftKey;
      if (shift || isBoxMode()) return;
      const kind = info.picked && info.layer ? facilityKindOfLayer(info.layer.id) : null;
      listener(kind === null || info.index < 0 ? null : { kind, idx: info.index });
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
 * 左右の列に隠れる余白も、paddingAt で新しい幅のものにする。
 * 返した関数で、合わせるのをやめる。
 */
export const keepExtentOnResize = (
  handle: MapHandle,
  paddingAt: (width: number) => MapPadding,
): (() => void) => {
  const { map } = handle;
  let width = map.getContainer().clientWidth;
  const onResize = (): void => {
    const next = map.getContainer().clientWidth;
    if (width > 0 && next > 0 && next !== width) {
      map.jumpTo({
        zoom: map.getZoom() + Math.log2(next / width),
        padding: paddingAt(next),
      });
    }
    width = next;
  };
  map.on("resize", onResize);
  return () => {
    map.off("resize", onResize);
  };
};

/**
 * 左右の列の開閉に合わせて、地図の余白を変える。映っている中心の場所が、見えている部分の中央へ滑る。
 * 緩急と時間は、列の動き（study.css）と同じにする。動きを減らす設定の環境では、MapLibre が動きを省く。
 */
export const easeMapPadding = ({ map }: MapHandle, padding: MapPadding): void => {
  map.easeTo({ padding, duration: PANEL_MS, easing: panelEasing });
};

/** いまの地図の位置と、地図の要素の幅（画素）。位置は、列に隠れていない部分の中央の場所である */
export const readPosition = ({
  map,
}: MapHandle): { readonly position: MapPosition; readonly width: number } => {
  const { lng, lat } = map.getCenter();
  return {
    position: { zoom: map.getZoom(), lat, lon: lng, bearing: 0 },
    width: map.getContainer().clientWidth,
  };
};

/** 地図をその位置へ、動きを付けずに移す。向きは北を上のままにする（lockNorthUp） */
export const jumpToPosition = ({ map }: MapHandle, { lon, lat, zoom }: MapPosition): void => {
  map.jumpTo({ center: [lon, lat], zoom });
};

/** 地図が動き終えるたびに知らせる。返した関数で知らせるのをやめる */
export const watchMoveEnd = ({ map }: MapHandle, listener: () => void): (() => void) => {
  map.on("moveend", listener);
  return () => {
    map.off("moveend", listener);
  };
};

/** 探したものへ動かす時間（ミリ秒） */
const MOVE_MS = 900;

/**
 * 探したものへ地図を動かす。施設は中央に置いて pointZoom まで寄り（もっと寄っていれば、ズームは変えない）、圏域は全体を収める。
 * 中央は、左右の列に隠れていない部分の中央である。animate が false なら、動きを付けない。
 */
export const moveToDestination = (
  handle: MapHandle,
  destination: Destination,
  pointZoom: number,
  animate: boolean,
): void => {
  const duration = animate ? MOVE_MS : 0;
  if (destination.kind === "bounds") {
    fitBBox(handle, destination.bounds, { duration });
    return;
  }
  const [lon, lat] = destination.position;
  const { map } = handle;
  map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), pointZoom), duration });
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
