import { describe, expect, it } from "vitest";
import { meshFillColors, NO_VALUE_COLOR, OFF_COLOR } from "./colors";
import { parseStudy20Manifest, STUDY20_DATA_DIR, study20DataUrl } from "./data";
import { BASE_YEAR, createTableSql, meshTableSql, YEARS } from "./sql";
import { VARS } from "./vars";

const MANIFEST = {
  exported_at: "2026-12-11T07:33:00Z",
  pref_code: 20,
  links: [
    {
      mesh_size: "1km",
      facility_kind: "fire",
      file: "links_fire_1km.parquet",
      nearest_file: "nearest_fire_1km.parquet",
      road_network: "OpenStreetMap",
    },
  ],
  facilities: [
    { facility_kind: "fire", file: "facilities_fire.parquet", site_file: "sites_fire.parquet" },
  ],
  meshes: [
    { mesh_size: "1km", mesh_file: "mesh_1km.parquet", pop_file: "mesh_pop_1km.parquet" },
    { mesh_size: "500m", mesh_file: "mesh_500m.parquet", pop_file: "mesh_pop_500m.parquet" },
  ],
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
    ]);
    expect(parsed.value.meshes.map((m) => m.meshSize)).toEqual(["1km", "500m"]);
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
  });
});

describe("study20DataUrl", () => {
  it("アプリの base の下の、検討ページのデータの置き場を指す", () => {
    expect(study20DataUrl("https://example.test/RightsizingJPMap/", "manifest.json")).toBe(
      `https://example.test/RightsizingJPMap/${STUDY20_DATA_DIR}manifest.json`,
    );
    expect(STUDY20_DATA_DIR).toBe("data/study-20/v1/");
  });
});

describe("SQL の組み立て", () => {
  it("メッシュの表は、選んだ年と比べる年の人口を結び、最寄りの施設を左結合する", () => {
    const sql = meshTableSql(2050);
    expect(sql).toContain("p.year = 2050");
    expect(sql).toContain(`b.year = ${BASE_YEAR}`);
    expect(sql).toContain("LEFT JOIN nearest");
    expect(sql).toContain("NOT p.masked");
  });

  it("選べない年と、形の違うファイルの名前は、例外にする", () => {
    expect(YEARS).not.toContain(2020);
    expect(() => meshTableSql(2020)).toThrow();
    expect(() => meshTableSql(2050.5)).toThrow();
    expect(() => createTableSql("mesh", "x'; DROP TABLE mesh; --")).toThrow();
    expect(createTableSql("mesh", "mesh_1km.parquet")).toBe(
      "CREATE OR REPLACE TABLE mesh AS SELECT * FROM read_parquet('mesh_1km.parquet')",
    );
  });
});

describe("meshFillColors", () => {
  it("条件を満たすメッシュを階級の色で、満たさないメッシュと値なしをグレーで塗る", () => {
    const { classification } = VARS.time;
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
