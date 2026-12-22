import { describe, expect, it } from "vitest";
import { meshFillColors, NO_VALUE_COLOR, OFF_COLOR } from "./colors";
import {
  hasLink,
  hasTimeData,
  isFacilityKind,
  kindsOf,
  parseStudy20Manifest,
  STUDY20_DATA_DIR,
  study20DataUrl,
  TIME_MODE_LABELS,
  TIME_MODES,
} from "./data";
import {
  BASE_YEAR,
  createTableSql,
  emptyNearestSql,
  medicalAreasSql,
  meshTableSql,
  YEARS,
} from "./sql";
import { VARS } from "./vars";

const MANIFEST = {
  exported_at: "2026-12-14T08:45:21Z",
  pref_code: 20,
  links: [
    {
      mesh_size: "1km",
      facility_kind: "fire",
      file: "links_fire_1km.parquet",
      nearest_file: "nearest_fire_1km.parquet",
      road_network: "OpenStreetMap",
    },
    {
      mesh_size: "1km",
      facility_kind: "medical",
      file: "links_medical_1km.parquet",
      nearest_file: "nearest_medical_1km.parquet",
      road_network: "OpenStreetMap",
      direction: "mesh_to_facility",
    },
  ],
  facilities: [
    { facility_kind: "fire", file: "facilities_fire.parquet", site_file: "sites_fire.parquet" },
    {
      facility_kind: "medical",
      file: "facilities_medical.parquet",
      site_file: "facilities_medical.parquet",
    },
  ],
  meshes: [
    { mesh_size: "1km", mesh_file: "mesh_1km.parquet", pop_file: "mesh_pop_1km.parquet" },
    { mesh_size: "500m", mesh_file: "mesh_500m.parquet", pop_file: "mesh_pop_500m.parquet" },
  ],
  conditions: [
    {
      condition: "stroke",
      mesh_size: "1km",
      nearest_file: "nearest_medical_stroke_1km.parquet",
    },
  ],
  medical_area_file: "secondary_medical_area.csv",
};

describe("parseStudy20Manifest", () => {
  it("書き出した目録を読む", () => {
    const parsed = parseStudy20Manifest(MANIFEST);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.links).toEqual([
      {
        meshSize: "1km",
        facilityKind: "fire",
        nearestFile: "nearest_fire_1km.parquet",
        roadNetwork: "OpenStreetMap",
      },
      {
        meshSize: "1km",
        facilityKind: "medical",
        nearestFile: "nearest_medical_1km.parquet",
        roadNetwork: "OpenStreetMap",
      },
    ]);
    expect(parsed.value.facilities.map((f) => f.siteFile)).toEqual([
      "sites_fire.parquet",
      "facilities_medical.parquet",
    ]);
    expect(parsed.value.meshes.map((m) => m.meshSize)).toEqual(["1km", "500m"]);
    expect(parsed.value.conditions).toEqual([
      {
        condition: "stroke",
        meshSize: "1km",
        nearestFile: "nearest_medical_stroke_1km.parquet",
      },
    ]);
    expect(parsed.value.medicalAreaFile).toBe("secondary_medical_area.csv");
    // リンクテーブルのない組では、時間を出せない
    expect(hasLink(parsed.value, "1km", "medical")).toBe(true);
    expect(hasLink(parsed.value, "500m", "medical")).toBe(false);
  });

  it("形の違う目録は、理由を返して受け付けない", () => {
    expect(parseStudy20Manifest(null).ok).toBe(false);
    expect(parseStudy20Manifest({ ...MANIFEST, meshes: "x" }).ok).toBe(false);
    expect(
      parseStudy20Manifest({
        ...MANIFEST,
        meshes: [{ mesh_size: "250m", mesh_file: "a.parquet", pop_file: "b.parquet" }],
      }).ok,
    ).toBe(false);
    // 置き場の外を指す名前は受け付けない
    expect(
      parseStudy20Manifest({
        ...MANIFEST,
        facilities: [{ facility_kind: "fire", site_file: "../secret.parquet" }],
      }).ok,
    ).toBe(false);
    expect(parseStudy20Manifest({ ...MANIFEST, medical_area_file: "../areas.csv" }).ok).toBe(false);
    // 知らない傷病は受け付けない
    expect(
      parseStudy20Manifest({
        ...MANIFEST,
        conditions: [{ condition: "cold", mesh_size: "1km", nearest_file: "a.parquet" }],
      }).ok,
    ).toBe(false);
  });
});

describe("kindsOf", () => {
  it("総所要時間には消防と病院の両方、ほかの時間にはその種類の施設だけが関わる", () => {
    expect(kindsOf("total")).toEqual(["fire", "medical"]);
    expect(kindsOf("fire")).toEqual(["fire"]);
    expect(kindsOf("medical")).toEqual(["medical"]);
  });

  it("見る時間は3つで、どれにも、設定の選択肢に出す名前がある", () => {
    expect(TIME_MODES).toEqual(["total", "fire", "medical"]);
    for (const mode of TIME_MODES) {
      expect(TIME_MODE_LABELS[mode]).not.toBe("");
    }
    expect(new Set(TIME_MODES.map((mode) => TIME_MODE_LABELS[mode])).size).toBe(TIME_MODES.length);
  });

  it("施設の種類は、消防と病院だけを受け付ける", () => {
    expect(isFacilityKind("fire")).toBe(true);
    expect(isFacilityKind("medical")).toBe(true);
    expect(isFacilityKind("total")).toBe(false);
    expect(isFacilityKind(null)).toBe(false);
  });
});

describe("hasTimeData", () => {
  // 消防のリンクテーブルは 1km と 500m にあり、病院のリンクテーブルは 1km にだけある
  const parsed = parseStudy20Manifest({
    ...MANIFEST,
    links: [
      ...MANIFEST.links,
      {
        mesh_size: "500m",
        facility_kind: "fire",
        nearest_file: "nearest_fire_500m.parquet",
        road_network: "OpenStreetMap",
      },
    ],
  });

  it("消防からの時間と病院までの時間は、その種類のリンクテーブルがあれば出せる", () => {
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(hasTimeData(parsed.value, "1km", "fire")).toBe(true);
    expect(hasTimeData(parsed.value, "1km", "medical")).toBe(true);
    expect(hasTimeData(parsed.value, "500m", "fire")).toBe(true);
    expect(hasTimeData(parsed.value, "500m", "medical")).toBe(false);
  });

  it("総所要時間は、消防と病院の両方のリンクテーブルがあるときだけ出せる", () => {
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(hasTimeData(parsed.value, "1km", "total")).toBe(true);
    expect(hasTimeData(parsed.value, "500m", "total")).toBe(false);
  });

  it("リンクテーブルが1つもなければ、どの時間も出せない", () => {
    const none = parseStudy20Manifest({ ...MANIFEST, links: [] });
    expect(none.ok).toBe(true);
    if (!none.ok) return;
    for (const mode of TIME_MODES) {
      expect(hasTimeData(none.value, "1km", mode)).toBe(false);
    }
  });
});

describe("study20DataUrl", () => {
  it("アプリの base の下の、検討ページのデータの置き場を指す", () => {
    expect(study20DataUrl("https://example.test/RightsizingJPMap/", "manifest.json")).toBe(
      `https://example.test/RightsizingJPMap/${STUDY20_DATA_DIR}manifest.json`,
    );
    expect(STUDY20_DATA_DIR).toBe("data/study-20/v5/");
  });
});

describe("SQL の組み立て", () => {
  it("メッシュの表は、選んだ年と比べる年の人口を結び、種類ごとの最寄りの施設を左結合する", () => {
    const sql = meshTableSql(2050);
    expect(sql).toContain("p.year = 2050");
    expect(sql).toContain(`b.year = ${BASE_YEAR}`);
    expect(sql).toContain("LEFT JOIN nearest_fire n_fire ON n_fire.mesh_code = m.mesh_code");
    expect(sql).toContain("LEFT JOIN nearest_medical n_medical");
    expect(sql).toContain("AS fire_time_min");
    expect(sql).toContain("AS medical_distance_km");
    expect(sql).toContain("AS medical_idx");
    expect(sql).toContain("NOT p.masked");
    expect(sql).toContain("AS demand");
    // 傷病ごとの最寄りの病院も、同じ問い合わせで読む
    expect(sql).toContain("LEFT JOIN nearest_medical_stroke n_medical_stroke");
    expect(sql).toContain("AS medical_stroke_time_min");
    expect(emptyNearestSql("medical")).toContain("CREATE OR REPLACE TABLE nearest_medical (");
  });

  it("選べない年と、形の違うファイルの名前は、例外にする", () => {
    expect(YEARS).not.toContain(2020);
    expect(() => meshTableSql(2020)).toThrow();
    expect(() => meshTableSql(2050.5)).toThrow();
    expect(() => createTableSql("mesh", "x'; DROP TABLE mesh; --")).toThrow();
    expect(createTableSql("mesh", "mesh_1km.parquet")).toBe(
      "CREATE OR REPLACE TABLE mesh AS SELECT * FROM read_parquet('mesh_1km.parquet')",
    );
    expect(medicalAreasSql("admin_geom.parquet", "secondary_medical_area.csv")).toContain(
      "read_csv('secondary_medical_area.csv'",
    );
    expect(() => medicalAreasSql("admin_geom.parquet", "x'; --.csv")).toThrow();
  });
});

describe("meshFillColors", () => {
  it("条件を満たすメッシュを階級の色で、満たさないメッシュと値なしをグレーで塗る", () => {
    const { classification } = VARS.fire;
    const colors = meshFillColors(
      Float32Array.of(3, 45, Number.NaN, 3),
      classification,
      [0, 0, 0, 4],
    );
    const at = (i: number) => Array.from(colors.subarray(i * 20, i * 20 + 4));
    expect(colors.length).toBe(4 * 5 * 4);
    expect(at(0)).toEqual(Array.from(classification.colors[0] ?? []));
    expect(at(1)).toEqual(Array.from(classification.colors.at(-1) ?? []));
    expect(at(2)).toEqual(Array.from(NO_VALUE_COLOR));
    expect(at(3)).toEqual(Array.from(OFF_COLOR));
    // 1つのメッシュの5つの頂点は、同じ色
    expect(Array.from(colors.subarray(16, 20))).toEqual(at(0));
  });
});
