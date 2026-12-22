// 検討ページ（study-20）のデータの置き場所と、目録（manifest.json）の形。
// ベースデータ（src/core/data/schema.ts の DATA_VERSION）とは別の版を持つ。
// リンクテーブルは 500m と医療機関が届くたびに書き出し直すので、ベースデータの版を巻き込まないためである。

import { err, ok, type Result } from "../result";

/** 検討ページのデータの版。GitHub Release の名前は study-20-<版> */
export const STUDY20_DATA_VERSION = "v5";

/** データの置き場の、アプリの base からの相対パス。末尾は / */
export const STUDY20_DATA_DIR = `data/study-20/${STUDY20_DATA_VERSION}/`;

export const STUDY20_MANIFEST_FILE = "manifest.json";

/** 対象の地域。ほかの都道府県のページを作るときは、ここと書き出しの設定（pipeline/study-20/export.sh）を替える */
export const STUDY20_REGION = {
  prefCode: 20,
  name: "長野県",
  /** 最初に映す範囲。西、南、東、北 */
  bounds: [137.25, 35.15, 138.8, 37.05],
} as const;

export const MESH_SIZES = ["1km", "500m"] as const;
export type MeshSize = (typeof MESH_SIZES)[number];

/** 施設の種類。medical は病院だけで、診療所と歯科診療所は入れない */
export const FACILITY_KINDS = ["fire", "medical"] as const;
export type FacilityKind = (typeof FACILITY_KINDS)[number];

export const FACILITY_KIND_LABELS: Readonly<Record<FacilityKind, string>> = {
  fire: "消防",
  medical: "病院",
};

/** 文の中で施設を指すときの名前（「最寄りの○○」） */
export const FACILITY_KIND_NOUNS: Readonly<Record<FacilityKind, string>> = {
  fire: "消防の施設",
  medical: "病院",
};

/**
 * 画面で見る時間。total は総所要時間（消防の施設からメッシュまで、現場での活動、メッシュから病院までの合計）、
 * fire は消防の施設からメッシュまで、medical はメッシュから病院までの時間である。
 * 値は、時間の変数の名前（vars.ts の VarKey）と同じにしてある。
 */
export const TIME_MODES = ["total", "fire", "medical"] as const;
export type TimeMode = (typeof TIME_MODES)[number];

/** 設定の選択肢に出す名前。左の列の1行に収まるよう、短くする。合計は、総所要時間のことである */
export const TIME_MODE_LABELS: Readonly<Record<TimeMode, string>> = {
  total: "合計",
  fire: "消防",
  medical: "病院",
};

const KINDS_OF: Readonly<Record<TimeMode, readonly FacilityKind[]>> = {
  total: FACILITY_KINDS,
  fire: ["fire"],
  medical: ["medical"],
};

/** その時間に関わる施設の種類。地図には、この種類の施設の印を出す */
export const kindsOf = (mode: TimeMode): readonly FacilityKind[] => KINDS_OF[mode];

/**
 * 傷病。救急車で運ぶ人の状態で、その傷病に対応する病院だけに最寄りを絞るために使う。
 * 病院が対応するかどうかは、長野県「機能別医療機関の一覧」（令和7年10月1日現在）による。
 */
export const CONDITIONS = [
  "severe",
  "stroke",
  "myocardial_infarction",
  "aortic_dissection",
  "perinatal",
  "child",
] as const;
export type Condition = (typeof CONDITIONS)[number];

/** 画面で選ぶ傷病。any は指定なしで、すべての病院を候補にする */
export const CONDITION_CHOICES = ["any", ...CONDITIONS] as const;
export type ConditionChoice = (typeof CONDITION_CHOICES)[number];

export const CONDITION_LABELS: Readonly<Record<ConditionChoice, string>> = {
  any: "指定なし（すべての病院）",
  severe: "重篤",
  stroke: "脳卒中疑い",
  myocardial_infarction: "心筋梗塞疑い",
  aortic_dissection: "大動脈解離疑い",
  perinatal: "重症度・緊急度が高い妊産婦",
  child: "重症度・緊急度が高い小児",
};

/** 見出しに添える、傷病の短い名前 */
export const CONDITION_SHORT_LABELS: Readonly<Record<Condition, string>> = {
  severe: "重篤",
  stroke: "脳卒中疑い",
  myocardial_infarction: "心筋梗塞疑い",
  aortic_dissection: "大動脈解離疑い",
  perinatal: "妊産婦",
  child: "小児",
};

/** 目録。何のファイルがあるかを、ページはここから知る */
export type Study20Manifest = {
  readonly exportedAt: string;
  readonly meshes: readonly {
    readonly meshSize: MeshSize;
    readonly meshFile: string;
    readonly popFile: string;
  }[];
  /** 施設の種類ごとの、拠点（同じ座標の施設をまとめたもの）の表。ページが読むのはこれである。病院は、施設の表をそのまま読む */
  readonly facilities: readonly {
    readonly facilityKind: FacilityKind;
    readonly siteFile: string;
  }[];
  /** メッシュの大きさと施設の種類の組ごとの、リンクテーブル。ない組は、時間を出せない */
  readonly links: readonly {
    readonly meshSize: MeshSize;
    readonly facilityKind: FacilityKind;
    /** 順位 1 の行だけの表。ページが読むのはこれである（D36） */
    readonly nearestFile: string;
    readonly roadNetwork: string;
  }[];
  /** 傷病とメッシュの大きさの組ごとの、その傷病に対応する病院だけでの最寄りの表 */
  readonly conditions: readonly {
    readonly condition: Condition;
    readonly meshSize: MeshSize;
    readonly nearestFile: string;
  }[];
  /** 市町村と二次医療圏の対応表（CSV） */
  readonly medicalAreaFile: string;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isMeshSize = (value: unknown): value is MeshSize => MESH_SIZES.some((size) => size === value);

export const isFacilityKind = (value: unknown): value is FacilityKind =>
  FACILITY_KINDS.some((kind) => kind === value);

export const isCondition = (value: unknown): value is Condition =>
  CONDITIONS.some((condition) => condition === value);

export const isConditionChoice = (value: unknown): value is ConditionChoice =>
  CONDITION_CHOICES.some((choice) => choice === value);

/** データのファイルの名前。置き場の直下のファイルだけを受け付ける */
const isFileName = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9_]+\.parquet$/.test(value);

const isCsvFileName = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9_]+\.csv$/.test(value);

/** JSON として読んだ目録を検査して、型を付ける。形が違えば、どこが違うかを返す */
export const parseStudy20Manifest = (value: unknown): Result<Study20Manifest, string> => {
  if (!isRecord(value)) return err("manifest がオブジェクトでない");
  const {
    exported_at: exportedAt,
    meshes,
    facilities,
    links,
    conditions,
    medical_area_file: medicalAreaFile,
  } = value;
  if (typeof exportedAt !== "string") return err("exported_at が文字列でない");
  if (
    !Array.isArray(meshes) ||
    !Array.isArray(facilities) ||
    !Array.isArray(links) ||
    !Array.isArray(conditions)
  ) {
    return err("meshes、facilities、links、conditions のどれかが配列でない");
  }
  if (!isCsvFileName(medicalAreaFile)) return err("medical_area_file が違う");
  const outMeshes: Study20Manifest["meshes"][number][] = [];
  for (const m of meshes) {
    if (!isRecord(m)) return err("meshes の要素がオブジェクトでない");
    const { mesh_size: meshSize, mesh_file: meshFile, pop_file: popFile } = m;
    if (!isMeshSize(meshSize)) return err("meshes の mesh_size が違う");
    if (!isFileName(meshFile) || !isFileName(popFile)) {
      return err("meshes のファイルの名前が違う");
    }
    outMeshes.push({ meshSize, meshFile, popFile });
  }
  const outFacilities: Study20Manifest["facilities"][number][] = [];
  for (const f of facilities) {
    if (!isRecord(f)) return err("facilities の要素がオブジェクトでない");
    const { facility_kind: facilityKind, site_file: siteFile } = f;
    if (!isFacilityKind(facilityKind) || !isFileName(siteFile)) {
      return err("facilities の facility_kind か site_file が違う");
    }
    outFacilities.push({ facilityKind, siteFile });
  }
  const outLinks: Study20Manifest["links"][number][] = [];
  for (const l of links) {
    if (!isRecord(l)) return err("links の要素がオブジェクトでない");
    const {
      mesh_size: meshSize,
      facility_kind: facilityKind,
      nearest_file: nearestFile,
      road_network: roadNetwork,
    } = l;
    if (!isMeshSize(meshSize) || !isFacilityKind(facilityKind)) {
      return err("links の mesh_size か facility_kind が違う");
    }
    if (!isFileName(nearestFile) || typeof roadNetwork !== "string") {
      return err("links の nearest_file か road_network が違う");
    }
    outLinks.push({ meshSize, facilityKind, nearestFile, roadNetwork });
  }
  const outConditions: Study20Manifest["conditions"][number][] = [];
  for (const c of conditions) {
    if (!isRecord(c)) return err("conditions の要素がオブジェクトでない");
    const { condition, mesh_size: meshSize, nearest_file: nearestFile } = c;
    if (!isCondition(condition) || !isMeshSize(meshSize) || !isFileName(nearestFile)) {
      return err("conditions の condition、mesh_size、nearest_file のどれかが違う");
    }
    outConditions.push({ condition, meshSize, nearestFile });
  }
  return ok({
    exportedAt,
    meshes: outMeshes,
    facilities: outFacilities,
    links: outLinks,
    conditions: outConditions,
    medicalAreaFile,
  });
};

/** メッシュの大きさと施設の種類の組に、リンクテーブルがあるか。なければ、その組では時間を出せない */
export const hasLink = (
  manifest: Study20Manifest,
  meshSize: MeshSize,
  facilityKind: FacilityKind,
): boolean =>
  manifest.links.some((l) => l.meshSize === meshSize && l.facilityKind === facilityKind);

/** メッシュの大きさと時間の組に、時間のデータがあるか。総所要時間には、消防と病院の両方のリンクテーブルが要る */
export const hasTimeData = (
  manifest: Study20Manifest,
  meshSize: MeshSize,
  mode: TimeMode,
): boolean => kindsOf(mode).every((kind) => hasLink(manifest, meshSize, kind));

/**
 * 検討ページのデータの URL を組み立てる。
 * appBase はアプリの base（vite.config.ts の base）を絶対 URL にしたものである。
 */
export const study20DataUrl = (appBase: string, file: string): string =>
  `${appBase.endsWith("/") ? appBase : `${appBase}/`}${STUDY20_DATA_DIR}${file}`;
