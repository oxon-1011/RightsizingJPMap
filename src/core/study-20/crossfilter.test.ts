import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Clauses,
  type CrossfilterOptions,
  crossfilter,
  type MeshData,
  meshDataOf,
  NO_CLAUSES,
} from "./crossfilter";
import type { MeshTable } from "./mesh-table";
import { toBin, VAR_KEYS, VARS, type VarKey } from "./vars";

type Row = {
  readonly lon: number;
  readonly lat: number;
  readonly pop: number;
  readonly change: number;
  readonly aging: number;
  readonly time: number;
  readonly facility: number;
};

const tableOf = (rows: readonly Row[]): MeshTable => ({
  length: rows.length,
  code: Uint32Array.from(rows.map((_, i) => 54380000 + i)),
  lon: Float64Array.from(rows.map((r) => r.lon)),
  lat: Float64Array.from(rows.map((r) => r.lat)),
  pop: Float32Array.from(rows.map((r) => r.pop)),
  changePct: Float32Array.from(rows.map((r) => r.change)),
  agingPct: Float32Array.from(rows.map((r) => r.aging)),
  timeMin: Float32Array.from(rows.map((r) => r.time)),
  facilityIdx: Int16Array.from(rows.map((r) => r.facility)),
});

const OPTIONS: CrossfilterOptions = {
  scatterX: "time",
  scatterY: "change",
  weightByPop: false,
  thresholdMin: 20,
  facilityCount: 3,
};

const sum = (values: ArrayLike<number>): number => Array.from(values).reduce((a, b) => a + b, 0);

// 4つのメッシュ。時間は 5、15、25、45 分
const ROWS: readonly Row[] = [
  { lon: 138.0, lat: 36.0, pop: 100, change: -10, aging: 30, time: 5, facility: 0 },
  { lon: 138.1, lat: 36.1, pop: 50, change: -40, aging: 45, time: 15, facility: 0 },
  { lon: 138.2, lat: 36.2, pop: 20, change: -60, aging: 60, time: 25, facility: 1 },
  { lon: 138.3, lat: 36.3, pop: 5, change: -100, aging: Number.NaN, time: 45, facility: 2 },
];
const DATA = meshDataOf(tableOf(ROWS));

const timeAtLeast20: Clauses = { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, time: [10, 30] } };

describe("crossfilter", () => {
  it("条件がなければ、すべてのメッシュが条件を満たし、pass は all と同じになる", () => {
    const r = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    expect(Array.from(r.fail)).toEqual([0, 0, 0, 0]);
    expect(r.count).toBe(4);
    expect(r.pop).toBe(175);
    expect(r.totalCount).toBe(4);
    expect(r.totalPop).toBe(175);
    for (const key of VAR_KEYS) {
      expect(Array.from(r.hist[key].pass)).toEqual(Array.from(r.hist[key].all));
    }
    expect(Array.from(r.scatter.pass)).toEqual(Array.from(r.scatter.all));
    expect(Array.from(r.facilityPop.all)).toEqual([150, 20, 5]);
    expect(Array.from(r.facilityMeshes.all)).toEqual([2, 1, 1]);
  });

  it("しきい値以上のメッシュの人口を数える", () => {
    const r = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    expect(r.popOver).toBe(25);
    expect(r.totalPopOver).toBe(25);
    expect(crossfilter(DATA, NO_CLAUSES, { ...OPTIONS, thresholdMin: 5 }).popOver).toBe(175);
  });

  it("ヒストグラムの範囲は、ほかのビューと集計値に効き、自分の棒には効かない", () => {
    const r = crossfilter(DATA, timeAtLeast20, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, true, false, false]);
    expect(r.count).toBe(2);
    expect(r.pop).toBe(25);
    // 自分の棒は、条件を当てない全体と同じ
    expect(Array.from(r.hist.time.pass)).toEqual(Array.from(r.hist.time.all));
    // ほかの変数の棒は、条件を満たす2つのメッシュだけ
    expect(sum(r.hist.pop.pass)).toBe(2);
    expect(sum(r.hist.change.pass)).toBe(2);
    expect(sum(r.scatter.pass)).toBe(2);
    expect(Array.from(r.facilityPop.pass)).toEqual([0, 20, 5]);
  });

  it("条件は AND でつなぐ", () => {
    const clauses: Clauses = {
      ...timeAtLeast20,
      ranges: { ...timeAtLeast20.ranges, change: [0, toBin(VARS.change, -80)] },
    };
    const r = crossfilter(DATA, clauses, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, true, true, false]);
    expect(r.count).toBe(1);
    // 時間の棒には、変化率の条件だけが効く（-100% の1つ）
    expect(sum(r.hist.time.pass)).toBe(1);
    // 変化率の棒には、時間の条件だけが効く（20 分以上の2つ）
    expect(sum(r.hist.change.pass)).toBe(2);
  });

  it("値のないメッシュは、その変数の棒に数えず、その変数の条件を満たさない", () => {
    const all = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    expect(all.hist.aging.missing).toBe(1);
    expect(sum(all.hist.aging.all)).toBe(3);
    expect(all.hist.time.missing).toBe(0);
    const aged: Clauses = { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, aging: [0, 19] } };
    const r = crossfilter(DATA, aged, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([false, false, false, true]);
  });

  it("地図の矩形は、メッシュの中心で判定する", () => {
    const geo = { west: 138.05, east: 138.25, south: 36.05, north: 36.25 };
    const r = crossfilter(DATA, { ...NO_CLAUSES, geo }, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, false, false, true]);
    expect(r.pop).toBe(70);
  });

  it("施設を選ぶと、その施設が最寄りのメッシュが残り、施設ごとの棒には効かない", () => {
    const r = crossfilter(DATA, { ...NO_CLAUSES, facilities: [0] }, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([false, false, true, true]);
    expect(Array.from(r.facilityPop.pass)).toEqual([150, 20, 5]);
    expect(sum(r.hist.time.pass)).toBe(2);
  });

  it("散布図の矩形は、ヒストグラムに効き、散布図のビンには効かない", () => {
    const scatter = { x: [0, 9], y: [0, VARS.change.bins - 1] } as const;
    const r = crossfilter(DATA, { ...NO_CLAUSES, scatter }, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([false, false, true, true]);
    expect(Array.from(r.scatter.pass)).toEqual(Array.from(r.scatter.all));
    expect(sum(r.hist.time.pass)).toBe(2);
  });

  it("散布図のビンは、y × 横のビンの数 + x に入る", () => {
    const r = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    const first = ROWS[0];
    if (first === undefined) throw new Error("行がない");
    const cell = toBin(VARS.change, first.change) * VARS.time.bins + toBin(VARS.time, first.time);
    expect(r.scatter.all[cell]).toBe(1);
    expect(r.scatter.all.length).toBe(VARS.time.bins * VARS.change.bins);
  });

  it("人口で数えると、棒の合計が人口になる", () => {
    const r = crossfilter(DATA, NO_CLAUSES, { ...OPTIONS, weightByPop: true });
    expect(sum(r.hist.time.all)).toBe(175);
    expect(sum(r.hist.aging.all)).toBe(170);
  });

  it("時間の値がない表では、時間の棒が空になり、しきい値以上の人口は 0 になる", () => {
    const noTime = meshDataOf(tableOf(ROWS.map((r) => ({ ...r, time: Number.NaN, facility: -1 }))));
    expect(noTime.hasTime).toBe(false);
    const r = crossfilter(noTime, NO_CLAUSES, OPTIONS);
    expect(sum(r.hist.time.all)).toBe(0);
    expect(r.hist.time.missing).toBe(4);
    expect(r.popOver).toBe(0);
    expect(r.pop).toBe(175);
    expect(sum(r.facilityPop.all)).toBe(0);
  });
});

// 1行ずつ素直に判定した結果と比べる
const rowArb: fc.Arbitrary<Row> = fc.record({
  lon: fc.double({ min: 137, max: 139, noNaN: true }),
  lat: fc.double({ min: 35, max: 37, noNaN: true }),
  pop: fc.integer({ min: 0, max: 5000 }),
  change: fc.oneof(fc.integer({ min: -100, max: 60 }), fc.constant(Number.NaN)),
  aging: fc.oneof(fc.integer({ min: 0, max: 100 }), fc.constant(Number.NaN)),
  time: fc.integer({ min: 0, max: 90 }),
  facility: fc.integer({ min: 0, max: 2 }),
});

const rangeArb = (key: VarKey) =>
  fc.option(
    fc
      .tuple(fc.nat(VARS[key].bins - 1), fc.nat(VARS[key].bins - 1))
      .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const),
    { nil: null },
  );

const clausesArb: fc.Arbitrary<Clauses> = fc.record({
  ranges: fc.record({
    time: rangeArb("time"),
    pop: rangeArb("pop"),
    change: rangeArb("change"),
    aging: rangeArb("aging"),
  }),
  scatter: fc.constant(null),
  geo: fc.option(fc.constant({ west: 137.5, east: 138.5, south: 35.5, north: 36.5 }), {
    nil: null,
  }),
  facilities: fc.option(fc.subarray([0, 1, 2], { minLength: 1 }), { nil: null }),
});

const passesAll = (data: MeshData, clauses: Clauses, i: number, skip: VarKey | null): boolean => {
  const { table, bins } = data;
  for (const key of VAR_KEYS) {
    const range = clauses.ranges[key];
    if (key === skip || range === null) continue;
    const bin = bins[key][i] ?? -1;
    if (bin < range[0] || bin > range[1]) return false;
  }
  const { geo, facilities } = clauses;
  if (geo !== null) {
    const lon = table.lon[i] ?? 0;
    const lat = table.lat[i] ?? 0;
    if (lon < geo.west || lon > geo.east || lat < geo.south || lat > geo.north) return false;
  }
  return facilities === null || facilities.includes(table.facilityIdx[i] ?? -1);
};

describe("crossfilter（性質）", () => {
  it("合否と集計値は、1行ずつ判定した結果と同じになる", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 40 }), clausesArb, (rows, clauses) => {
        const data = meshDataOf(tableOf(rows));
        const r = crossfilter(data, clauses, OPTIONS);
        const expected = rows.map((_, i) => passesAll(data, clauses, i, null));
        expect(Array.from(r.fail).map((f) => f === 0)).toEqual(expected);
        expect(r.count).toBe(expected.filter(Boolean).length);
        expect(r.pop).toBe(sum(rows.map((row, i) => (expected[i] === true ? row.pop : 0))));
        expect(r.totalPop).toBe(sum(rows.map((row) => row.pop)));
      }),
    );
  });

  it("ヒストグラムの pass は、自分の条件を除いて判定した結果と同じになる", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 40 }), clausesArb, (rows, clauses) => {
        const data = meshDataOf(tableOf(rows));
        const r = crossfilter(data, clauses, OPTIONS);
        for (const key of VAR_KEYS) {
          const expected = new Array<number>(VARS[key].bins).fill(0);
          rows.forEach((_, i) => {
            const bin = data.bins[key][i] ?? -1;
            if (bin >= 0 && passesAll(data, clauses, i, key)) {
              expected[bin] = (expected[bin] ?? 0) + 1;
            }
          });
          expect(Array.from(r.hist[key].pass)).toEqual(expected);
          // pass は all を超えない
          r.hist[key].pass.forEach((v, bin) => {
            expect(v).toBeLessThanOrEqual(r.hist[key].all[bin] ?? 0);
          });
        }
      }),
    );
  });
});
