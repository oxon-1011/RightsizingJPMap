import { describe, expect, it } from "vitest";
import {
  type CrossfilterOptions,
  crossfilter,
  meshDataOf,
  NO_CLAUSES,
} from "../../core/study-20/crossfilter";
import {
  type FacilitiesByKind,
  type FireFacility,
  type Hospital,
  type MeshBase,
  meshTableOf,
} from "../../core/study-20/mesh-table";
import { everyCondition } from "../../core/study-20/test-support";
import { candidateCount, facilityCard, kpis, markerAt, meshCard, rankRows } from "./view";

const NaN_ = Number.NaN;

// 4 メッシュ、消防の施設が 3 つ、病院が 2 つ。
// 消防の施設 0 が 2 メッシュ（人口 100 と 300）、施設 1 が 1 メッシュ（600）、最後のメッシュは施設なし。
// 病院 0 が 1 メッシュ（100）、病院 1 が 2 メッシュ（300 と 600）、最後のメッシュは病院なし
const base: MeshBase = {
  length: 4,
  code: Uint32Array.of(1, 2, 3, 4),
  lon: Float64Array.of(138, 138.1, 138.2, 138.3),
  lat: Float64Array.of(36, 36, 36, 36),
  pop: Float32Array.of(100, 300, 600, 50),
  changePct: Float32Array.of(-10, -60, 5, NaN_),
  agingPct: Float32Array.of(30, 55, 25, NaN_),
  demand: Float32Array.of(8, 40, 30, NaN_),
  nearest: {
    fire: {
      timeMin: Float32Array.of(5, 25, 8.4, NaN_),
      distanceKm: Float32Array.of(2.5, 18.04, 4, NaN_),
      idx: Int16Array.of(0, 0, 1, -1),
    },
    medical: {
      timeMin: Float32Array.of(12, 40.4, 9.4, NaN_),
      distanceKm: Float32Array.of(6, 31.26, 1.2, NaN_),
      idx: Int16Array.of(0, 1, 1, -1),
    },
  },
  // 傷病に対応するのは、病院 0 だけである
  nearestByCondition: everyCondition({
    timeMin: Float32Array.of(12, 55, 30, NaN_),
    distanceKm: Float32Array.of(6, 44, 21, NaN_),
    idx: Int16Array.of(0, 0, 0, -1),
  }),
};

// 総所要時間の列は、本物の関数に作らせる。37、85.4、37.8 分と、値なしになる
const table = meshTableOf(base, "any");

const hospital = (idx: number, patch: Partial<Hospital> = {}): Hospital => ({
  kind: "medical",
  idx,
  ids: [`medical-${idx}`],
  name: `第${idx}病院`,
  address: "長野県長野市1-1",
  lon: 138,
  lat: 36,
  beds: 120,
  asOf: "2026-06-01",
  conditions: [],
  ...patch,
});

const facility = (idx: number, patch: Partial<FireFacility> = {}): FireFacility => ({
  kind: "fire",
  idx,
  ids: [`fire-${idx}`],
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

const hospitals = [hospital(0, { conditions: ["severe", "stroke"] }), hospital(1)];

const byKind: FacilitiesByKind = { fire: facilities, medical: hospitals };

const options: CrossfilterOptions = {
  scatterX: "fire",
  scatterY: "change",
  weight: "pop",
  thresholdVar: "fire",
  thresholdMin: 20,
  facilityCounts: { fire: facilities.length, medical: hospitals.length },
};

const data = meshDataOf(table);
const all = crossfilter(data, NO_CLAUSES, options);
// 消防からの時間が 20 分以上のメッシュ（2 番めだけ）に絞る
const far = crossfilter(
  data,
  { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, fire: [10, 30] } },
  options,
);

describe("kpis", () => {
  it("人口、推計搬送人員、しきい値以上の人口を、割合を添えて返す", () => {
    const [pop, demand, over] = kpis(all, 20, true, "fire");
    expect(pop?.value).toBe("1,050 人");
    expect(pop?.note).toBe("合計 1,050 人の 100.0%。4 メッシュ（全 4）");
    expect(demand?.value).toBe("78 人/年");
    expect(demand?.note).toBe("合計 78 人/年の 100.0%");
    expect(kpis(far, 20, true, "fire")[1]?.value).toBe("40 人/年");
    expect(over?.label).toBe("うち、消防から 20 分以上の人口");
    expect(over?.value).toBe("300 人");
    expect(over?.note).toContain("28.6%");
  });

  it("病院では、見出しを「病院まで」にする", () => {
    expect(kpis(all, 30, true, "medical")[2]?.label).toBe("うち、病院まで 30 分以上の人口");
  });

  it("総所要時間では、見出しを「総所要時間が」にし、総所要時間がしきい値以上の人口を出す", () => {
    // 総所要時間が 40 分以上のメッシュは、85.4 分の 2 番めだけ
    const byTotal = crossfilter(data, NO_CLAUSES, {
      ...options,
      thresholdVar: "total",
      thresholdMin: 40,
    });
    const over = kpis(byTotal, 40, true, "total")[2];
    expect(over?.label).toBe("うち、総所要時間が 40 分以上の人口");
    expect(over?.value).toBe("300 人");
    expect(over?.note).toBe("条件を満たす人口の 28.6%。搬送人員は 40 人/年");
  });

  it("時間のデータがなければ、しきい値以上の人口を出さない", () => {
    expect(kpis(all, 20, false, "fire")[2]?.value).toBe("—");
    expect(kpis(all, 40, false, "total")[2]).toEqual({
      label: "うち、総所要時間が 40 分以上の人口",
      value: "—",
      note: "このメッシュの大きさでは、この時間のデータがない",
    });
  });
});

describe("rankRows", () => {
  it("ほかの条件を満たす人口の多い順に並べ、同じ名前の署には消防本部の名前を添える", () => {
    const rows = rankRows(facilities, all.facilities.fire.pop, [], "any");
    expect(rows.map((r) => r.key)).toEqual([1, 0, 2]);
    expect(rows[0]).toMatchObject({ label: "南部消防署（A 消防本部）", all: 600, pass: 600 });
    expect(rows[1]).toMatchObject({ label: "第0消防署", all: 400, pass: 400, selected: false });
  });

  it("条件を当てると、満たす分の順に並べ替える", () => {
    const rows = rankRows(facilities, far.facilities.fire.pop, [], "any");
    expect(rows.map((r) => r.key)).toEqual([0, 1, 2]);
    expect(rows[0]).toMatchObject({ all: 400, pass: 300 });
  });

  it("最寄りのメッシュがない施設も、末尾に並べる", () => {
    const rows = rankRows(facilities, all.facilities.fire.pop, [2], "any");
    expect(rows.map((r) => r.key)).toEqual([1, 0, 2]);
    expect(rows[2]).toMatchObject({ all: 0, selected: true });
  });

  it("病院の棒は、病院の集計を渡して作る。メッシュの数の集計も、同じ並べ方にする", () => {
    const byPop = rankRows(hospitals, far.facilities.medical.pop, [], "any");
    expect(byPop.map((r) => r.key)).toEqual([1, 0]);
    expect(byPop[0]).toMatchObject({ label: "第1病院", all: 900, pass: 300, selected: false });
    const byMeshes = rankRows(hospitals, all.facilities.medical.meshes, [], "any");
    expect(byMeshes[0]).toMatchObject({ key: 1, all: 2, pass: 2 });
  });

  it("傷病を選ぶと、対応する病院だけを並べる。消防の施設は、傷病によらず並べる", () => {
    const rows = rankRows(hospitals, all.facilities.medical.pop, [], "stroke");
    expect(rows.map((r) => r.key)).toEqual([0]);
    expect(rankRows(facilities, all.facilities.fire.pop, [], "stroke")).toHaveLength(3);
    expect(candidateCount(hospitals, "stroke")).toBe(1);
    expect(candidateCount(hospitals, "any")).toBe(2);
    expect(candidateCount(facilities, "stroke")).toBe(3);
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

  it("病院の集計は、病院が最寄りのメッシュで数える", () => {
    // 病院 1 が最寄りなのは 2、3 番め（人口 300 と 600）。条件を満たすのは 2 番めだけ
    const card = facilityCard(hospital(1), far, true);
    expect(card.title).toBe("第1病院");
    expect(card.rows.map((r) => r.value)).toEqual([
      "長野県長野市1-1",
      "120 床",
      "一覧に記載なし",
      "2",
      "1",
      "900 人",
      "300 人",
    ]);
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
      { label: "対応する傷病", value: "一覧に記載なし", stacked: true },
    ]);
    const severe = facilityCard(hospital(0, { conditions: ["severe", "stroke"] }), all, false);
    expect(severe.rows[2]?.value).toBe("重篤、脳卒中疑い");
    expect(facilityCard(hospital(0, { beds: null }), all, false).rows[1]?.value).toBe("数は不明");
  });
});

describe("meshCard", () => {
  it("人口の値のあとに、最寄りの消防の施設、現場での活動、最寄りの病院、総所要時間を並べる", () => {
    const card = meshCard(table, 1, byKind, "any");
    expect(card.title).toBe("メッシュ 2");
    expect(card.rows.map((r) => r.label)).toEqual([
      "人口",
      "人口の変化率",
      "高齢化率",
      "推計搬送人員",
      "最寄りの消防の施設",
      "そこからここまで",
      "現場での活動",
      "最寄りの病院",
      "ここからそこまで",
      "総所要時間",
    ]);
    expect(card.rows.map((r) => r.value)).toEqual([
      "300 人",
      "-60 %",
      "55 %",
      "40 人/年",
      "第0消防署",
      "25 分、18.0 km",
      "20 分（固定）",
      "第1病院",
      "40 分、31.3 km",
      "85 分",
    ]);
  });

  it("施設の名前の行だけを、見出しの下に値を置く行にする", () => {
    const stacked = meshCard(table, 1, byKind, "any").rows.filter((r) => r.stacked === true);
    expect(stacked.map((r) => r.label)).toEqual(["最寄りの消防の施設", "最寄りの病院"]);
  });

  it("傷病を選ぶと、病院の見出しに傷病を添え、対応する病院までの時間を出す", () => {
    const card = meshCard(meshTableOf(base, "stroke"), 1, byKind, "stroke");
    expect(card.rows.slice(7).map((r) => [r.label, r.value])).toEqual([
      ["最寄りの病院（脳卒中疑い）", "第0病院"],
      ["ここからそこまで", "55 分、44.0 km"],
      ["総所要時間", "100 分"],
    ]);
  });

  it("同じ名前の署には、消防本部の名前を添える", () => {
    expect(meshCard(table, 2, byKind, "any").rows[4]?.value).toBe("南部消防署（A 消防本部）");
  });

  it("総所要時間は、上の行に出した分（四捨五入した値）に、現場での活動の 20 分を足す", () => {
    // 8.4 分と 9.4 分。もとの値を足すと 37.8 分だが、行に出した 8 分と 9 分を足して 37 分にする
    const values = meshCard(table, 2, byKind, "any").rows.map((r) => r.value);
    expect(values.slice(5)).toEqual([
      "8 分、4.0 km",
      "20 分（固定）",
      "第1病院",
      "9 分、1.2 km",
      "37 分",
    ]);
    expect(Math.round(table.totalMin[2] ?? NaN_)).toBe(38);
  });

  it("値のない欄は — にする。どちらかの時間がなければ、総所要時間も出さない", () => {
    expect(meshCard(table, 3, byKind, "any").rows.map((r) => r.value)).toEqual([
      "50 人",
      "—",
      "—",
      "—",
      "—",
      "—",
      "20 分（固定）",
      "—",
      "—",
      "—",
    ]);
    const fireOnly = meshTableOf(
      {
        ...base,
        nearest: {
          fire: base.nearest.fire,
          medical: {
            timeMin: new Float32Array(4).fill(NaN_),
            distanceKm: new Float32Array(4).fill(NaN_),
            idx: new Int16Array(4).fill(-1),
          },
        },
      },
      "any",
    );
    const rows = meshCard(fireOnly, 1, byKind, "any").rows.map((r) => r.value);
    expect(rows.slice(4)).toEqual(["第0消防署", "25 分、18.0 km", "20 分（固定）", "—", "—", "—"]);
    const medicalOnly = meshTableOf(
      {
        ...base,
        nearest: {
          fire: {
            timeMin: new Float32Array(4).fill(NaN_),
            distanceKm: new Float32Array(4).fill(NaN_),
            idx: new Int16Array(4).fill(-1),
          },
          medical: base.nearest.medical,
        },
      },
      "any",
    );
    expect(
      meshCard(medicalOnly, 1, byKind, "any")
        .rows.map((r) => r.value)
        .slice(4),
    ).toEqual(["—", "—", "20 分（固定）", "第1病院", "40 分、31.3 km", "—"]);
  });
});

describe("markerAt", () => {
  it("メッシュの値の位置を、ビンの単位で返す。メッシュか値がなければ null", () => {
    expect(markerAt(table, "fire", 1)).toBe(12.5);
    expect(markerAt(table, "fire", 3)).toBeNull();
    expect(markerAt(table, "fire", -1)).toBeNull();
  });

  it("総所要時間の位置は、20 分から始まる軸の上で返す", () => {
    // 85.4 分は、(85.4 - 20) / 2 = 32.7 番めのビンの位置
    expect(markerAt(table, "total", 1)).toBeCloseTo(32.7, 4);
    expect(markerAt(table, "total", 3)).toBeNull();
  });
});
