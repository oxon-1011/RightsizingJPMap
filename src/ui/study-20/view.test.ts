import { describe, expect, it } from "vitest";
import { crossfilter, meshDataOf, NO_CLAUSES } from "../../core/study-20/crossfilter";
import type { Facility, MeshTable } from "../../core/study-20/mesh-table";
import { facilityCard, kpis, markerAt, meshCard, rankRows } from "./view";

const NaN_ = Number.NaN;

// 4 メッシュ、3 施設。施設 0 が 2 メッシュ（人口 100 と 300）、施設 1 が 1 メッシュ（600）、最後のメッシュは施設なし
const table: MeshTable = {
  length: 4,
  code: Uint32Array.of(1, 2, 3, 4),
  lon: Float64Array.of(138, 138.1, 138.2, 138.3),
  lat: Float64Array.of(36, 36, 36, 36),
  pop: Float32Array.of(100, 300, 600, 50),
  changePct: Float32Array.of(-10, -60, 5, NaN_),
  agingPct: Float32Array.of(30, 55, 25, NaN_),
  timeMin: Float32Array.of(5, 25, 8, NaN_),
  facilityIdx: Int16Array.of(0, 0, 1, -1),
};

const facility = (idx: number, patch: Partial<Facility> = {}): Facility => ({
  idx,
  type: "fire_station",
  hqName: "A 消防本部",
  name: `第${idx}消防署`,
  withHq: false,
  lon: 138,
  lat: 36,
  ambulances: 2,
  ambulancesAsOf: "2025-04-01",
  ...patch,
});

const facilities = [
  facility(0),
  facility(1, { name: "南部消防署", ambulances: 0 }),
  facility(2, { name: "南部消防署", hqName: "B 消防本部", ambulances: null, ambulancesAsOf: null }),
];

const options = {
  scatterX: "time",
  scatterY: "change",
  weightByPop: true,
  thresholdMin: 20,
  facilityCount: facilities.length,
} as const;

const data = meshDataOf(table);
const all = crossfilter(data, NO_CLAUSES, options);
// 時間が 20 分以上のメッシュ（2 番めだけ）に絞る
const far = crossfilter(
  data,
  { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, time: [10, 30] } },
  options,
);

describe("kpis", () => {
  it("人口、メッシュの数、しきい値以上の人口を、割合を添えて返す", () => {
    const [pop, count, over] = kpis(all, 20, true);
    expect(pop?.value).toBe("1,050 人");
    expect(pop?.note).toContain("100.0%");
    expect(count?.value).toBe("4");
    expect(over?.value).toBe("300 人");
    expect(over?.note).toContain("28.6%");
  });

  it("時間のデータがなければ、しきい値以上の人口を出さない", () => {
    expect(kpis(all, 20, false)[2]?.value).toBe("—");
  });
});

describe("rankRows", () => {
  it("ほかの条件を満たす人口の多い順に並べ、同じ名前の署には消防本部の名前を添える", () => {
    const rows = rankRows(facilities, all, [], 2);
    expect(rows.map((r) => r.key)).toEqual([1, 0]);
    expect(rows[0]).toMatchObject({ label: "南部消防署（A 消防本部）", all: 600, pass: 600 });
    expect(rows[1]).toMatchObject({ label: "第0消防署", all: 400, pass: 400, selected: false });
  });

  it("条件を当てると、満たす分の順に並べ替える", () => {
    const rows = rankRows(facilities, far, [], 2);
    expect(rows.map((r) => r.key)).toEqual([0, 1]);
    expect(rows[0]).toMatchObject({ all: 400, pass: 300 });
  });

  it("選んでいる施設は、順位が下でも末尾に足す", () => {
    const rows = rankRows(facilities, all, [2], 1);
    expect(rows.map((r) => r.key)).toEqual([1, 2]);
    expect(rows[1]?.selected).toBe(true);
  });
});

describe("facilityCard", () => {
  it("属性と、最寄りのメッシュの集計を並べる", () => {
    const card = facilityCard(facility(0), far, true);
    expect(card.title).toBe("第0消防署");
    expect(card.subtitle).toBe("消防署、A 消防本部");
    expect(card.rows.map((r) => r.value)).toEqual(["2 台", "2", "1", "400 人", "300 人"]);
    expect(card.rows[0]?.label).toBe("救急車（2025-04-01 時点）");
  });

  it("救急車が 0 台の施設は「なし」、分からない施設は「台数は不明」と書く", () => {
    expect(facilityCard(facilities[1] ?? facility(1), all, true).rows[0]?.value).toBe("なし");
    expect(facilityCard(facilities[2] ?? facility(2), all, true).rows[0]).toEqual({
      label: "救急車",
      value: "台数は不明",
    });
  });

  it("時間のデータがなければ、最寄りのメッシュの集計を出さない", () => {
    expect(facilityCard(facility(0), all, false).rows).toHaveLength(1);
  });

  it("消防本部と同じ場所の署は、副題にそのことを書く", () => {
    expect(facilityCard(facility(0, { withHq: true }), all, true).subtitle).toBe(
      "消防署、A 消防本部（本部と同じ場所）",
    );
  });

  it("消防本部は、種別だけを副題にする", () => {
    expect(facilityCard(facility(0, { type: "hq", name: "A 消防本部" }), all, true).subtitle).toBe(
      "消防本部",
    );
  });
});

describe("meshCard", () => {
  it("変数の値と最寄りの施設を並べ、値のない欄は — にする", () => {
    expect(meshCard(table, 1, facilities).rows.map((r) => r.value)).toEqual([
      "25 分",
      "300 人",
      "-60 %",
      "55 %",
      "第0消防署",
    ]);
    expect(meshCard(table, 3, facilities).rows.map((r) => r.value)).toEqual([
      "—",
      "50 人",
      "—",
      "—",
      "—",
    ]);
  });
});

describe("markerAt", () => {
  it("メッシュの値の位置を、ビンの単位で返す。メッシュか値がなければ null", () => {
    expect(markerAt(table, "time", 1)).toBe(12.5);
    expect(markerAt(table, "time", 3)).toBeNull();
    expect(markerAt(table, "time", -1)).toBeNull();
  });
});
