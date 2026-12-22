// 検討ページ（study-20）のストアと、つなぎの手続き。io を呼ぶのは、このファイルだけである。
// ストアが持つもとの状態は、設定と条件（core の StudyState）、読み込んだメッシュの表のもとと施設である。
// メッシュの表（総所要時間の列を足したもの）と、集計の結果は、commit の中の1か所で、もとの状態から導く。
// 地図は、commit のたびに描き直す。

import { createStore, type StoreApi } from "zustand/vanilla";
import { hex } from "../../core/classify/color";
import { adminGeomFile, DATA_FILES } from "../../core/data/schema";
import { buildMeshGeometry, type MeshGeometry } from "../../core/mesh/geometry";
import {
  halfMeshCodeToBounds,
  latLonToHalfMeshCode,
  latLonToMeshCode,
  meshCodeToBounds,
} from "../../core/mesh/mesh-code";
import {
  formatPositionHash,
  type MapPosition,
  parsePositionHash,
  withHashValue,
} from "../../core/position/hash";
import { err, ok, type Result } from "../../core/result";
import { meshFillColors } from "../../core/study-20/colors";
import {
  type CrossfilterResult,
  crossfilter,
  type MeshData,
  meshDataOf,
} from "../../core/study-20/crossfilter";
import {
  CONDITIONS,
  FACILITY_KINDS,
  type FacilityKind,
  kindsOf,
  type MeshSize,
  parseStudy20Manifest,
  STUDY20_MANIFEST_FILE,
  STUDY20_REGION,
  type Study20Manifest,
  study20DataUrl,
} from "../../core/study-20/data";
import {
  destinationOf,
  type Focus,
  facilityZoom,
  formatFocusHash,
  fromBaseZoom,
  parseFocusHash,
  sameFocus,
  toBaseZoom,
} from "../../core/study-20/focus";
import { mapPaddingOf, PANELS_OPEN, type PanelSide, type Panels } from "../../core/study-20/layout";
import { ACCENT_HEX, FACILITY_HEX, FACILITY_MARK_URLS } from "../../core/study-20/marks";
import {
  areaShapesFromRows,
  type MedicalArea,
  type MedicalAreas,
  medicalAreasOf,
} from "../../core/study-20/medical-area";
import {
  type FacilitiesByKind,
  type Facility,
  type FacilityRef,
  facilitiesFromRows,
  isCandidate,
  type MeshBase,
  meshBaseFromColumns,
  meshTableOf,
  NO_FACILITIES,
} from "../../core/study-20/mesh-table";
import {
  createTableSql,
  emptyNearestSql,
  FACILITIES_SQL,
  medicalAreasSql,
  meshTableSql,
  type StudyTable,
} from "../../core/study-20/sql";
import {
  fitToData,
  INITIAL_STATE,
  type Settings,
  type StudyState,
  toggleFacility,
  withGeo,
} from "../../core/study-20/state";
import { columnOf, VARS, type VarKey } from "../../core/study-20/vars";
import { fetchBytes } from "../../io/bytes";
import { type DuckDb, query, registerFile, startDuckDb } from "../../io/duckdb";
import { readHash, replaceHash, watchHash } from "../../io/hash";
import {
  BASEMAP_STYLE_FILE,
  type MapHandle,
  type MapPointerEvent,
  startMap,
  stopMap,
  watchPointer,
} from "../../io/map";
import { fetchJson, queryColumns } from "../../io/study-data";
import {
  addMedicalAreas,
  easeMapPadding,
  type FacilityPoint,
  type FocusMark,
  facilityKindOfLayer,
  jumpToPosition,
  keepExtentOnResize,
  lockNorthUp,
  moveToDestination,
  readPosition,
  setMedicalAreasVisible,
  setStudyLayers,
  watchBoxSelect,
  watchMapClick,
  watchMoveEnd,
} from "../../io/study-map";
import { appBaseUrl, baseDataUrl, publicFileUrl } from "../data-url";
import { FOCUS_HASH_NAME, POSITION_HASH_NAME } from "../hash-names";
import { ATTRIBUTION_DETAILS_URL } from "../links";

export type LoadStatus =
  | { readonly kind: "loading" }
  | { readonly kind: "ready" }
  | { readonly kind: "error"; readonly message: string };

export type StudyStoreState = {
  readonly status: LoadStatus;
  /** 設定と条件 */
  readonly state: StudyState;
  readonly manifest: Study20Manifest | null;
  /** 種類ごとの施設の表 */
  readonly facilitiesByKind: FacilitiesByKind;
  /** 読み込んだメッシュの表のもと。loaded は、それを作ったときの年とメッシュの大きさ */
  readonly base: MeshBase | null;
  readonly loaded: { readonly year: number; readonly meshSize: MeshSize } | null;
  /** 二次医療圏の境界を読めなかったときの理由。境界がなくても、ほかの表示は使える */
  readonly medicalAreasError: string | null;
  /** 二次医療圏。読み終えるまでは空 */
  readonly medicalAreas: readonly MedicalArea[];
  /** 検索で探したもの。地図に印を付け、施設ならカードを出す。条件ではないので、集計には効かない */
  readonly focus: Focus | null;
  /** メッシュの表（総所要時間の列を足したもの）と、列ごとのビン。base と、選んだ傷病から導く */
  readonly data: MeshData | null;
  /** 設定を変えて、メッシュの表を作り直している間は true */
  readonly busy: boolean;
  /** data、条件、設定から導いた集計の結果 */
  readonly result: CrossfilterResult | null;
  /** 「範囲で選ぶ」を押している間は true。地図の通常のドラッグが、矩形の選択になる */
  readonly boxMode: boolean;
  /** 左右の列を開いているか */
  readonly panels: Panels;
};

/** ポインタの下のもの。動かすたびに変わるので、集計のストアと分ける */
export type StudyHoverState = {
  /** メッシュの表の添字。なければ -1 */
  readonly mesh: number;
  /** 施設。なければ null */
  readonly facility: FacilityRef | null;
};

const sameFacility = (a: FacilityRef | null, b: FacilityRef | null): boolean =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.idx === b.idx);

const MESH_LAYER_ID = "study-mesh";
const MESH_OPACITY = 0.8;
/** 選んだ矩形の枠の色。選んだ施設の印と同じ色にする */
const BOX_COLOR = hex(ACCENT_HEX);
/** 探したものの印の色。選んだもの（条件）と見分けるために、ふだんの施設の印と同じ色にする */
const FOCUS_COLOR = hex(FACILITY_HEX);

/** URL のズームとして受け付ける範囲。窓が小さいほど大きな値になるので、地図のズームの範囲（4〜16）より広く取る。地図のズームの範囲は、MapLibre が守る */
const HASH_ZOOM_RANGE = { minZoom: 0, maxZoom: 20 };

const readPositionHash = (hash: string): MapPosition | null =>
  parsePositionHash(hash, POSITION_HASH_NAME, HASH_ZOOM_RANGE);

const describe = (error: { readonly kind: string; readonly message?: string }): string =>
  error.message === undefined ? error.kind : `${error.kind}: ${error.message}`;

/** 集計に効く設定。これが変わらなければ、集計をやり直さない */
const sameOptions = (a: Settings, b: Settings): boolean =>
  a.scatterX === b.scatterX &&
  a.scatterY === b.scatterY &&
  a.weight === b.weight &&
  a.timeMode === b.timeMode &&
  a.thresholdMin === b.thresholdMin;

export type Study = {
  readonly store: StoreApi<StudyStoreState>;
  readonly hover: StoreApi<StudyHoverState>;
  /** DuckDB を起動し、目録とデータを読む */
  readonly boot: () => Promise<void>;
  /** 設定と条件を変える。年かメッシュの大きさが変われば、メッシュの表を読み直す */
  readonly update: (change: (state: StudyState) => StudyState) => void;
  readonly setBoxMode: (on: boolean) => void;
  /** 左右の列を開くか閉じる。地図の見えている部分が変わるので、地図も合わせて動かす */
  readonly setPanelOpen: (side: PanelSide, open: boolean) => void;
  /** 検索で探したものへ地図を動かし、印を付ける */
  readonly focusOn: (focus: Focus) => void;
  /** グラフの側から、ポインタを置いている施設を知らせる */
  readonly setHoverFacility: (facility: FacilityRef | null) => void;
  readonly attachMap: (container: HTMLElement) => Promise<void>;
  readonly detachMap: () => void;
};

export const createStudy = (): Study => {
  const store = createStore<StudyStoreState>(() => ({
    status: { kind: "loading" },
    state: INITIAL_STATE,
    manifest: null,
    facilitiesByKind: NO_FACILITIES,
    base: null,
    loaded: null,
    medicalAreasError: null,
    medicalAreas: [],
    focus: null,
    data: null,
    busy: false,
    result: null,
    boxMode: false,
    panels: PANELS_OPEN,
  }));
  const hover = createStore<StudyHoverState>(() => ({ mesh: -1, facility: null }));

  let duck: DuckDb | null = null;
  let map: MapHandle | null = null;
  let mapGeneration = 0;
  let unwatchMap: readonly (() => void)[] = [];
  /** 二次医療圏の境界と、それをいまの地図に足したか */
  let medicalAreas: MedicalAreas | null = null;
  let medicalAreasAdded = false;
  /** データを読み終えたか。読めなかったものがあっても、もう増えなければ true */
  let bootFinished = false;
  /** URL が指していて、データか地図を待っているもの。moveMap は、URL に地図の位置がなく、そこへ地図を動かすとき true */
  let pendingFocus: { readonly hash: string; readonly moveMap: boolean } | null = null;
  /** DuckDB に登録したファイルと、いま表にしているメッシュの大きさ */
  const registered = new Set<string>();
  let tables: { meshSize: MeshSize } | null = null;
  /** メッシュの形と、コードから添字への対応。メッシュコードの配列が変わったときだけ作り直す */
  let shape: {
    code: Uint32Array;
    meshSize: MeshSize;
    geometry: MeshGeometry;
    index: Map<number, number>;
  } | null = null;
  /** 地図の色。集計の結果か、塗る変数が変わったときだけ作り直す */
  let fill: { result: CrossfilterResult; colorBy: VarKey; colors: Uint8Array; key: number } | null =
    null;
  /** 種類ごとの施設の位置。施設の表が変わったときだけ作り直す */
  const points = new Map<
    FacilityKind,
    { facilities: readonly Facility[]; points: readonly FacilityPoint[] }
  >();
  const pointsOf = (
    kind: FacilityKind,
    facilities: readonly Facility[],
  ): readonly FacilityPoint[] => {
    const cached = points.get(kind);
    if (cached !== undefined && cached.facilities === facilities) return cached.points;
    const made = facilities.map((f): FacilityPoint => [f.lon, f.lat]);
    points.set(kind, { facilities, points: made });
    return made;
  };

  const fail = (message: string): void => {
    store.setState({ status: { kind: "error", message }, busy: false });
  };

  const focusSources = () => {
    const { facilitiesByKind, medicalAreas: areas } = store.getState();
    return { facilities: facilitiesByKind, areas };
  };

  const focusMark = (): FocusMark | null => {
    const { focus, facilitiesByKind, medicalAreas: areas } = store.getState();
    if (focus === null) return null;
    if (focus.kind === "area") {
      const area = areas.find((a) => a.name === focus.name);
      return area === undefined ? null : { kind: "area", outline: area.outline };
    }
    const facility = facilitiesByKind[focus.kind][focus.idx];
    return facility === undefined
      ? null
      : {
          kind: "facility",
          point: [facility.lon, facility.lat],
          icon: FACILITY_MARK_URLS[focus.kind].normal,
        };
  };

  const draw = (): void => {
    const { data, result, loaded, state, facilitiesByKind } = store.getState();
    if (map === null || data === null || result === null || loaded === null) return;
    const { table } = data;
    // 年を変えても、メッシュの集合は変わらない（sql.ts の meshTableSql）。形と索引は、大きさが変わったときだけ作り直す
    if (
      shape === null ||
      shape.meshSize !== loaded.meshSize ||
      shape.code.length !== table.code.length
    ) {
      const index = new Map<number, number>();
      table.code.forEach((code, i) => {
        index.set(code, i);
      });
      shape = {
        code: table.code,
        meshSize: loaded.meshSize,
        geometry: buildMeshGeometry(
          table.code,
          loaded.meshSize === "500m" ? halfMeshCodeToBounds : meshCodeToBounds,
        ),
        index,
      };
    }
    const { colorBy } = state.settings;
    if (fill === null || fill.result !== result || fill.colorBy !== colorBy) {
      fill = {
        result,
        colorBy,
        colors: meshFillColors(columnOf(table, colorBy), VARS[colorBy].classification, result.fail),
        key: (fill?.key ?? 0) + 1,
      };
    }
    const hovered = hover.getState().facility;
    const drawn = setStudyLayers(map, {
      mesh: {
        id: MESH_LAYER_ID,
        geometry: shape.geometry,
        fillColors: fill.colors,
        colorKey: String(fill.key),
        visible: true,
      },
      meshOpacity: MESH_OPACITY,
      // 見ている時間に関わる種類の施設だけを出す。病院は、消防の施設の上に描く
      facilities: kindsOf(state.settings.timeMode).map((kind) => ({
        kind,
        points: pointsOf(kind, facilitiesByKind[kind]),
        selected: state.clauses.facilities[kind] ?? [],
        hidden: new Set(
          facilitiesByKind[kind]
            .filter((f) => !isCandidate(f, state.settings.condition))
            .map((f) => f.idx),
        ),
        hovered: hovered?.kind === kind ? hovered.idx : null,
        icons: FACILITY_MARK_URLS[kind],
      })),
      box: state.clauses.geo,
      boxColor: BOX_COLOR,
      focus: focusMark(),
      focusColor: FOCUS_COLOR,
    });
    if (!drawn.ok) fail(`地図を描けなかった（${describe(drawn.error)}）`);
  };

  /**
   * ストアを書き換える。メッシュの表を導き、状態をその表に合わせ
   * （値のない時間があれば、その時間に頼る条件と塗りを外す）、集計のもとが変わっていれば、集計をやり直す。
   * そのあと地図を描き直す。見る時間と傷病の切り替えは、読み込み済みの列を使うだけで、ここで済む。
   */
  const commit = (
    patch: Partial<
      Pick<StudyStoreState, "status" | "state" | "facilitiesByKind" | "base" | "loaded">
    >,
  ): void => {
    const prev = store.getState();
    const merged = { ...prev, ...patch };
    const data =
      merged.base === null
        ? null
        : prev.data === null ||
            merged.base !== prev.base ||
            merged.state.settings.condition !== prev.state.settings.condition
          ? meshDataOf(meshTableOf(merged.base, merged.state.settings.condition))
          : prev.data;
    const next = {
      ...merged,
      data,
      state: data === null ? merged.state : fitToData(merged.state, data),
    };
    const stale =
      next.data !== prev.data ||
      next.facilitiesByKind !== prev.facilitiesByKind ||
      next.state.clauses !== prev.state.clauses ||
      !sameOptions(next.state.settings, prev.state.settings);
    const { settings, clauses } = next.state;
    const result =
      next.data === null
        ? null
        : stale || prev.result === null
          ? crossfilter(next.data, clauses, {
              scatterX: settings.scatterX,
              scatterY: settings.scatterY,
              weight: settings.weight,
              thresholdVar: settings.timeMode,
              thresholdMin: settings.thresholdMin,
              facilityCounts: {
                fire: next.facilitiesByKind.fire.length,
                medical: next.facilitiesByKind.medical.length,
              },
            })
          : prev.result;
    store.setState({ ...next, result }, true);
    draw();
  };

  /** ファイルを取得して DuckDB に登録する。登録済みなら何もしない */
  const register = async (
    db: DuckDb,
    file: string,
    url = study20DataUrl(appBaseUrl(), file),
  ): Promise<Result<void, string>> => {
    if (registered.has(file)) return ok(undefined);
    const bytes = await fetchBytes(url);
    if (!bytes.ok) return err(`${file} を読めなかった（${describe(bytes.error)}）`);
    const added = await registerFile(db, file, bytes.value);
    if (!added.ok) return err(`${file} を登録できなかった（${describe(added.error)}）`);
    registered.add(file);
    return ok(undefined);
  };

  /** 施設の表を読む。表は loadTables が作ってある */
  const readFacilities = async (
    db: DuckDb,
    kind: FacilityKind,
  ): Promise<Result<readonly Facility[], string>> => {
    const rows = await query(db, FACILITIES_SQL[kind]);
    if (!rows.ok) return err(`施設の表を読めなかった（${describe(rows.error)}）`);
    const { columns, numRows } = rows.value;
    return facilitiesFromRows(
      kind,
      Array.from({ length: numRows }, (_, i) =>
        Object.fromEntries(columns.map((column) => [column.name, column.values[i] ?? null])),
      ),
    );
  };

  /**
   * 選んだメッシュの大きさのファイルを読んで表を作り、種類ごとの施設の表を読む。
   * 施設と最寄りの表は、すべての種類の分を作る。メッシュのカードが、どの種類の最寄りの施設も出すからである。
   */
  const loadTables = async (
    db: DuckDb,
    manifest: Study20Manifest,
    meshSize: MeshSize,
  ): Promise<Result<FacilitiesByKind, string>> => {
    const mesh = manifest.meshes.find((m) => m.meshSize === meshSize);
    if (mesh === undefined) return err("目録に、選んだメッシュの大きさのファイルがない");
    const sources: (readonly [StudyTable, string])[] = [
      ["mesh", mesh.meshFile],
      ["mesh_pop", mesh.popFile],
    ];
    // リンクテーブルのない組では、空の表を置く。時間、距離、最寄りの施設は値なしになる（D36）
    const empties: string[] = [];
    for (const kind of FACILITY_KINDS) {
      const facility = manifest.facilities.find((f) => f.facilityKind === kind);
      if (facility === undefined) return err(`目録に、施設の表がない（${kind}）`);
      sources.push([`facilities_${kind}`, facility.siteFile]);
      const link = manifest.links.find((l) => l.meshSize === meshSize && l.facilityKind === kind);
      if (link === undefined) empties.push(emptyNearestSql(kind));
      else sources.push([`nearest_${kind}`, link.nearestFile]);
    }
    for (const condition of CONDITIONS) {
      const entry = manifest.conditions.find(
        (c) => c.meshSize === meshSize && c.condition === condition,
      );
      if (entry === undefined) empties.push(emptyNearestSql(`medical_${condition}`));
      else sources.push([`nearest_medical_${condition}`, entry.nearestFile]);
    }
    const fetched = await Promise.all(sources.map(([, file]) => register(db, file)));
    const failed = fetched.find((r) => !r.ok);
    if (failed !== undefined && !failed.ok) return failed;
    const statements = [...sources.map(([table, file]) => createTableSql(table, file)), ...empties];
    for (const sql of statements) {
      const created = await query(db, sql);
      if (!created.ok) return err(`表を作れなかった（${describe(created.error)}）`);
    }
    const fire = await readFacilities(db, "fire");
    if (!fire.ok) return fire;
    const medical = await readFacilities(db, "medical");
    if (!medical.ok) return medical;
    return ok({ fire: fire.value, medical: medical.value });
  };

  /** 市町村の形（ベースデータ）と、二次医療圏の対応表を読み、圏域の境界を作る */
  const loadMedicalAreas = async (
    db: DuckDb,
    { medicalAreaFile }: Study20Manifest,
  ): Promise<Result<MedicalAreas, string>> => {
    const geometryFile = "admin_geom.parquet";
    const fetched = await Promise.all([
      register(db, medicalAreaFile),
      register(db, geometryFile, baseDataUrl(adminGeomFile(String(STUDY20_REGION.prefCode)))),
    ]);
    const failed = fetched.find((r) => !r.ok);
    if (failed !== undefined && !failed.ok) return failed;
    const table = await query(db, medicalAreasSql(geometryFile, medicalAreaFile));
    if (!table.ok) return err(describe(table.error));
    const { columns, numRows } = table.value;
    const shapes = areaShapesFromRows(
      Array.from({ length: numRows }, (_, i) =>
        Object.fromEntries(columns.map((column) => [column.name, column.values[i] ?? null])),
      ),
    );
    return shapes.ok ? ok(medicalAreasOf(shapes.value)) : shapes;
  };

  /** いまの設定で、メッシュの表を読み直す */
  const rebuildOnce = async (): Promise<void> => {
    const { manifest, state } = store.getState();
    if (duck === null || manifest === null) return;
    const { settings } = state;
    let { facilitiesByKind } = store.getState();
    if (tables === null || tables.meshSize !== settings.meshSize) {
      const loaded = await loadTables(duck, manifest, settings.meshSize);
      if (!loaded.ok) return fail(loaded.error);
      tables = { meshSize: settings.meshSize };
      facilitiesByKind = loaded.value;
    }
    const columns = await queryColumns(duck, meshTableSql(settings.year));
    if (!columns.ok) return fail(`メッシュの表を作れなかった（${describe(columns.error)}）`);
    const base = meshBaseFromColumns(columns.value.numRows, columns.value.columns);
    if (!base.ok) return fail(`メッシュの表の形が違う（${base.error}）`);
    // 待っている間にメッシュの大きさが変わっていたら、この結果は使わない。
    // 古い表に合わせて、いまの条件を外してしまうからである。次の読み直しが、すぐあとに流れる。
    // 年だけが変わったときは、メッシュの集合が同じなので、途中の年もそのまま映す
    if (store.getState().state.settings.meshSize !== settings.meshSize) return;
    commit({
      status: { kind: "ready" },
      base: base.value,
      facilitiesByKind,
      loaded: { year: settings.year, meshSize: settings.meshSize },
    });
  };

  // 読み直しは1つずつ流す。DuckDB の表は1組だけなので、重ねて流すと別の設定の表を読んでしまう。
  // 流している間に設定がまた変わったら、終わったあとにもう1回だけ、いちばん新しい設定で流す
  let rebuildPending = false;
  let rebuilding = false;
  const rebuild = async (): Promise<void> => {
    rebuildPending = true;
    if (rebuilding) return;
    rebuilding = true;
    store.setState({ busy: true });
    while (rebuildPending) {
      rebuildPending = false;
      await rebuildOnce();
    }
    rebuilding = false;
    store.setState({ busy: false });
  };

  /** 探したものの印を付け替え、URL も合わせる */
  const setFocus = (focus: Focus | null): void => {
    pendingFocus = null;
    if (sameFocus(focus, store.getState().focus)) return;
    store.setState({ focus });
    replaceHash(formatFocusHash(readHash(), FOCUS_HASH_NAME, focus, focusSources().facilities));
    draw();
  };

  const moveToFocus = (focus: Focus, animate: boolean): void => {
    if (map === null) return;
    const destination = destinationOf(focus, focusSources());
    if (destination === null) return;
    moveToDestination(map, destination, facilityZoom(readPosition(map).width), animate);
  };

  const focusOn = (focus: Focus): void => {
    setFocus(focus);
    moveToFocus(focus, true);
  };

  /** URL が指すものに、印を付ける。データか地図がまだなら、待ったままにする。データと地図がそろうたびに呼ぶ */
  const resolvePendingFocus = (): void => {
    if (pendingFocus === null || map === null) return;
    const { hash, moveMap } = pendingFocus;
    const focus = parseFocusHash(hash, FOCUS_HASH_NAME, focusSources());
    if (focus === null) {
      // 読み終えても見つからないものは、URL から取り除く。画面にないものを、共有する URL に残さないためである
      if (bootFinished) {
        pendingFocus = null;
        replaceHash(withHashValue(readHash(), FOCUS_HASH_NAME, null));
      }
      return;
    }
    setFocus(focus);
    if (moveMap) moveToFocus(focus, false);
  };

  /** URL の位置に地図を移し、URL が指すものに印を付ける */
  const followHash = (hash: string): void => {
    const position = readPositionHash(hash);
    if (map !== null && position !== null) {
      jumpToPosition(map, fromBaseZoom(position, readPosition(map).width));
    }
    pendingFocus = { hash, moveMap: position === null };
    resolvePendingFocus();
  };

  const boot = async (): Promise<void> => {
    const [started, json] = await Promise.all([
      startDuckDb(),
      fetchJson(study20DataUrl(appBaseUrl(), STUDY20_MANIFEST_FILE)),
    ]);
    if (!started.ok) return fail(`DuckDB を起動できなかった（${describe(started.error)}）`);
    if (!json.ok) return fail(`データの目録を読めなかった（${describe(json.error)}）`);
    const manifest = parseStudy20Manifest(json.value);
    if (!manifest.ok) return fail(`データの目録の形が違う（${manifest.error}）`);
    duck = started.value;
    store.setState({ manifest: manifest.value });
    await rebuild();
    resolvePendingFocus();
    // 境界は、メッシュと施設を出したあとに読む。はじめの表示を待たせないためである
    const areas = await loadMedicalAreas(started.value, manifest.value);
    if (areas.ok) {
      medicalAreas = areas.value;
      store.setState({ medicalAreas: areas.value.areas });
      showMedicalAreas();
    } else {
      store.setState({ medicalAreasError: areas.error });
    }
    bootFinished = true;
    resolvePendingFocus();
  };

  const update = (change: (state: StudyState) => StudyState): void => {
    const prev = store.getState().state;
    const next = change(prev);
    if (next === prev) return;
    const a = prev.settings;
    const b = next.settings;
    // 見る時間か傷病を変えると、地図に出す施設が変わるので、ポインタを置いていた施設を忘れる
    if (a.timeMode !== b.timeMode || a.condition !== b.condition)
      hover.setState({ facility: null });
    commit({ state: next });
    if (a.showMedicalAreas !== b.showMedicalAreas) showMedicalAreas();
    if (a.year !== b.year || a.meshSize !== b.meshSize) void rebuild();
  };

  const onPointer = (event: MapPointerEvent): void => {
    const prev = hover.getState();
    if (event.kind === "leave") {
      if (prev.mesh !== -1 || prev.facility !== null) hover.setState({ mesh: -1, facility: null });
      return;
    }
    const { lon, lat, feature } = event.hit;
    const code =
      shape === null
        ? null
        : shape.meshSize === "500m"
          ? latLonToHalfMeshCode({ lat, lon })
          : latLonToMeshCode({ lat, lon });
    const mesh = code === null ? -1 : (shape?.index.get(code) ?? -1);
    const kind = feature === null ? null : facilityKindOfLayer(feature.layerId);
    const facility = feature === null || kind === null ? null : { kind, idx: feature.index };
    if (mesh !== prev.mesh || !sameFacility(facility, prev.facility)) {
      hover.setState({ mesh, facility });
    }
  };

  // ポインタを置いた施設の印を大きくするために、施設が変わったら描き直す
  hover.subscribe((next, prev) => {
    if (!sameFacility(next.facility, prev.facility)) draw();
  });

  /** 読み込んだ境界を地図に足し、設定に合わせて出すか隠す。境界と地図は、どちらが先にできるか決まっていない */
  const showMedicalAreas = (): void => {
    if (map === null || medicalAreas === null) return;
    if (!medicalAreasAdded) {
      const added = addMedicalAreas(map, medicalAreas);
      if (!added.ok) {
        fail(`二次医療圏の境界を描けなかった（${describe(added.error)}）`);
        return;
      }
      medicalAreasAdded = true;
    }
    const shown = setMedicalAreasVisible(map, store.getState().state.settings.showMedicalAreas);
    if (!shown.ok) fail(`二次医療圏の境界を切り替えられなかった（${describe(shown.error)}）`);
  };

  const detachMap = (): void => {
    mapGeneration++;
    for (const unwatch of unwatchMap) unwatch();
    unwatchMap = [];
    if (map !== null) stopMap(map);
    map = null;
    medicalAreasAdded = false;
  };

  /** いまの列の開閉での、地図の余白 */
  const paddingAt = (width: number) => mapPaddingOf(store.getState().panels, width);

  const setPanelOpen = (side: PanelSide, open: boolean): void => {
    const { panels } = store.getState();
    if (panels[side] === open) return;
    store.setState({ panels: { ...panels, [side]: open } });
    if (map !== null) easeMapPadding(map, paddingAt(map.map.getContainer().clientWidth));
  };

  const writePosition = (): void => {
    if (map === null) return;
    const { position, width } = readPosition(map);
    replaceHash(formatPositionHash(readHash(), POSITION_HASH_NAME, toBaseZoom(position, width)));
  };

  /** アドレスバーの URL を書き換えたときと、同じページの別の場所の URL を開いたとき */
  const onHashChange = (hash: string): void => {
    setFocus(null);
    followHash(hash);
  };

  const attachMap = async (container: HTMLElement): Promise<void> => {
    detachMap();
    const generation = mapGeneration;
    const started = await startMap({
      container,
      styleUrl: publicFileUrl(BASEMAP_STYLE_FILE),
      adminTilesUrl: baseDataUrl(DATA_FILES.adminTiles),
      bounds: STUDY20_REGION.bounds,
      padding: paddingAt(container.clientWidth),
      attributionDetailsUrl: ATTRIBUTION_DETAILS_URL,
      positionHashName: null,
    });
    if (!started.ok) return fail(`地図を作れなかった（${describe(started.error)}）`);
    if (generation !== mapGeneration) {
      // 作っているあいだに片付けられた（React の StrictMode で2回つないだときなど）
      stopMap(started.value);
      return;
    }
    map = started.value;
    // 地図を作っている間に、列を開閉していることがある
    map.map.setPadding(paddingAt(container.clientWidth));
    followHash(readHash());
    const isBoxMode = (): boolean => store.getState().boxMode;
    lockNorthUp(map);
    unwatchMap = [
      keepExtentOnResize(map, paddingAt),
      watchPointer(map, onPointer),
      // 検索で付けた印は、地図のどこかをクリックすると消える
      watchMapClick(map, isBoxMode, (facility) => {
        setFocus(null);
        if (facility !== null) {
          update((s) => ({ ...s, clauses: toggleFacility(s.clauses, facility) }));
        }
      }),
      watchMoveEnd(map, writePosition),
      watchHash(onHashChange),
      watchBoxSelect(map, isBoxMode, (geo) =>
        update((s) => ({ ...s, clauses: withGeo(s.clauses, geo) })),
      ),
    ];
    draw();
    showMedicalAreas();
  };

  return {
    store,
    hover,
    boot,
    update,
    focusOn,
    setBoxMode: (on) => store.setState({ boxMode: on }),
    setPanelOpen,
    setHoverFacility: (facility) => {
      if (!sameFacility(hover.getState().facility, facility)) hover.setState({ facility });
    },
    attachMap,
    detachMap,
  };
};
