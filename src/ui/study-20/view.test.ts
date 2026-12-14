import { describe, expect, it } from "vitest";
import { crossfilter, meshDataOf, NO_CLAUSES } from "../../core/study-20/crossfilter";
import type {
  FacilitiesByKind,
  FireFacility,
  Hospital,
  MeshNearest,
  MeshTable,
} from "../../core/study-20/mesh-table";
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

// 最寄りの病院。メッシュ 0 と 1 は病院 0、メッシュ 2 は病院 1、最後のメッシュは病院なし
const nearest: MeshNearest = {
  fire: {
    timeMin: table.timeMin,
    distanceKm: Float32Array.of(2.5, 18.04, 4, NaN_),
    idx: table.facilityIdx,
  },
  medical: {
    timeMin: Float32Array.of(12, 40.4, 3, NaN_),
    distanceKm: Float32Array.of(6, 31.26, 1.2, NaN_),
    idx: Int16Array.of(0, 0, 1, -1),
  },
};

const hospital = (idx: number, patch: Partial<Hospital> = {}): Hospital => ({
  kind: "medical",
  idx,
  name: `第${idx}病院`,
  address: "長野県長野市1-1",
  lon: 138,
  lat: 36,
  beds: 120,
  asOf: "2026-06-01",
  ...patch,
});

const facility = (idx: number, patch: Partial<FireFacility> = {}): FireFacility => ({
  kind: "fire",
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

const byKind: FacilitiesByKind = { fire: facilities, medical: [hospital(0), hospital(1)] };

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
    const [pop, count, over] = kpis(all, 20, true, "fire");
    expect(pop?.value).toBe("1,050 人");
    expect(pop?.note).toContain("100.0%");
    expect(count?.value).toBe("4");
    expect(over?.label).toBe("うち、消防から 20 分以上の人口");
    expect(over?.value).toBe("300 人");
    expect(over?.note).toContain("28.6%");
  });

  it("病院では、見出しを「病院まで」にする", () => {
    expect(kpis(all, 30, true, "medical")[2]?.label).toBe("うち、病院まで 30 分以上の人口");
  });

  it("時間のデータがなければ、しきい値以上の人口を出さない", () => {
    expect(kpis(all, 20, false, "fire")[2]?.value).toBe("—");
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

  it("病院は、所在地と病床の数を並べる。病床の数がなければ「数は不明」と書く", () => {
    const card = facilityCard(hospital(0), all, false);
    expect(card.subtitle).toBe("病院");
    expect(card.rows).toEqual([
      { label: "所在地", value: "長野県長野市1-1", stacked: true },
      { label: "病床（2026-06-01 時点）", value: "120 床" },
    ]);
    expect(facilityCard(hospital(0, { beds: null }), all, false).rows[1]?.value).toBe("数は不明");
  });
});

describe("meshCard", () => {
  it("人口の値のあとに、最寄りの消防の施設と病院の名前、時間、距離と、時間の合計を並べる", () => {
    const card = meshCard(table, nearest, 1, byKind);
    expect(card.rows.map((r) => r.label)).toEqual([
      "人口",
      "人口の変化率",
      "高齢化率",
      "最寄りの消防の施設",
      "そこからここまで",
      "最寄りの病院",
      "ここからそこまで",
      "消防 → ここ → 病院の合計",
    ]);
    expect(card.rows.map((r) => r.value)).toEqual([
      "300 人",
      "-60 %",
      "55 %",
      "第0消防署",
      "25 分、18.0 km",
      "第0病院",
      "40 分、31.3 km",
      "65 分",
    ]);
  });

  it("同じ名前の署には、消防本部の名前を添える", () => {
    expect(meshCard(table, nearest, 2, byKind).rows[3]?.value).toBe("南部消防署（A 消防本部）");
  });

  it("値のない欄は — にする。どちらかの時間がなければ、合計も出さない", () => {
    expect(meshCard(table, nearest, 3, byKind).rows.map((r) => r.value)).toEqual([
      "50 人",
      "—",
      "—",
      "—",
      "—",
      "—",
      "—",
      "—",
    ]);
    const fireOnly: MeshNearest = {
      ...nearest,
      medical: {
        timeMin: new Float32Array(4).fill(NaN_),
        distanceKm: new Float32Array(4).fill(NaN_),
        idx: new Int16Array(4).fill(-1),
      },
    };
    const rows = meshCard(table, fireOnly, 1, byKind).rows.map((r) => r.value);
    expect(rows.slice(3)).toEqual(["第0消防署", "25 分、18.0 km", "—", "—", "—"]);
  });
});

describe("markerAt", () => {
  it("メッシュの値の位置を、ビンの単位で返す。メッシュか値がなければ null", () => {
    expect(markerAt(table, "time", 1)).toBe(12.5);
    expect(markerAt(table, "time", 3)).toBeNull();
    expect(markerAt(table, "time", -1)).toBeNull();
  });
});
