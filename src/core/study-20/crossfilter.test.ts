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
import { FACILITY_KINDS, type FacilityKind } from "./data";
import { type MeshBase, type MeshTable, meshTableOf, ON_SCENE_MIN, totalMinOf } from "./mesh-table";
import { everyCondition } from "./test-support";
import { toBin, VAR_KEYS, VARS, type VarKey } from "./vars";

type Row = {
  readonly lon: number;
  readonly lat: number;
  readonly pop: number;
  readonly change: number;
  readonly aging: number;
  readonly demand: number;
  /** 消防の施設からの時間（分）と、最寄りの消防の施設の番号 */
  readonly fire: number;
  readonly fireIdx: number;
  /** 病院までの時間（分）と、最寄りの病院の番号 */
  readonly medical: number;
  readonly medicalIdx: number;
};

const baseOf = (rows: readonly Row[]): MeshBase => ({
  length: rows.length,
  code: Uint32Array.from(rows.map((_, i) => 54380000 + i)),
  lon: Float64Array.from(rows.map((r) => r.lon)),
  lat: Float64Array.from(rows.map((r) => r.lat)),
  pop: Float32Array.from(rows.map((r) => r.pop)),
  changePct: Float32Array.from(rows.map((r) => r.change)),
  agingPct: Float32Array.from(rows.map((r) => r.aging)),
  demand: Float32Array.from(rows.map((r) => r.demand)),
  nearest: {
    fire: {
      timeMin: Float32Array.from(rows.map((r) => r.fire)),
      distanceKm: Float32Array.from(rows.map((r) => r.fire / 2)),
      idx: Int16Array.from(rows.map((r) => r.fireIdx)),
    },
    medical: {
      timeMin: Float32Array.from(rows.map((r) => r.medical)),
      distanceKm: Float32Array.from(rows.map((r) => r.medical / 2)),
      idx: Int16Array.from(rows.map((r) => r.medicalIdx)),
    },
  },
  // 傷病を選ぶと、どのメッシュも、病院 1 まで 70 分になる
  nearestByCondition: everyCondition({
    timeMin: new Float32Array(rows.length).fill(70),
    distanceKm: new Float32Array(rows.length).fill(35),
    idx: new Int16Array(rows.length).fill(1),
  }),
});

// 総所要時間の列は、本物の関数に作らせる
const tableOf = (rows: readonly Row[]): MeshTable => meshTableOf(baseOf(rows), "any");

const OPTIONS: CrossfilterOptions = {
  scatterX: "fire",
  scatterY: "change",
  weight: "mesh",
  thresholdVar: "fire",
  thresholdMin: 20,
  facilityCounts: { fire: 3, medical: 2 },
};

const sum = (values: ArrayLike<number>): number => Array.from(values).reduce((a, b) => a + b, 0);

// 4つのメッシュ。消防からの時間は 5、15、25、45 分、病院までの時間は 10、30、8、50 分。
// 総所要時間は、現場での活動の 20 分を足して 35、65、53、115 分になる
const ROWS: readonly Row[] = [
  {
    lon: 138.0,
    lat: 36.0,
    pop: 100,
    change: -10,
    aging: 30,
    demand: 12,
    fire: 5,
    fireIdx: 0,
    medical: 10,
    medicalIdx: 0,
  },
  {
    lon: 138.1,
    lat: 36.1,
    pop: 50,
    change: -40,
    aging: 45,
    demand: 6,
    fire: 15,
    fireIdx: 0,
    medical: 30,
    medicalIdx: 1,
  },
  {
    lon: 138.2,
    lat: 36.2,
    pop: 20,
    change: -60,
    aging: 60,
    demand: 2,
    fire: 25,
    fireIdx: 1,
    medical: 8,
    medicalIdx: 1,
  },
  {
    lon: 138.3,
    lat: 36.3,
    pop: 5,
    change: -100,
    aging: Number.NaN,
    demand: Number.NaN,
    fire: 45,
    fireIdx: 2,
    medical: 50,
    medicalIdx: 0,
  },
];
const DATA = meshDataOf(tableOf(ROWS));

const fireAtLeast20: Clauses = { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, fire: [10, 30] } };

describe("totalMinOf と meshTableOf", () => {
  it("総所要時間は、消防からの時間と病院までの時間に、現場での活動の時間を足す", () => {
    const { nearest } = baseOf(ROWS);
    expect(ON_SCENE_MIN).toBe(20);
    expect(totalMinOf(nearest)[0]).toBe(5 + ON_SCENE_MIN + 10);
    expect(Array.from(totalMinOf(nearest))).toEqual([35, 65, 53, 115]);
  });

  it("消防か病院のどちらかの時間がないメッシュは、総所要時間が NaN になる", () => {
    const [first] = ROWS;
    if (first === undefined) throw new Error("行がない");
    const { nearest } = baseOf([
      first,
      { ...first, fire: Number.NaN },
      { ...first, medical: Number.NaN },
      { ...first, fire: Number.NaN, medical: Number.NaN },
    ]);
    expect(Array.from(totalMinOf(nearest))).toEqual([35, Number.NaN, Number.NaN, Number.NaN]);
  });

  it("メッシュの表は、もとの列と同じ配列を指し、総所要時間の列を足す", () => {
    const base = baseOf(ROWS);
    const table = meshTableOf(base, "any");
    expect(table.pop).toBe(base.pop);
    expect(table.nearest).toBe(base.nearest);
    expect(Array.from(table.totalMin)).toEqual(Array.from(totalMinOf(base.nearest)));
  });

  it("傷病を選ぶと、病院までの時間と総所要時間が、その傷病に対応する病院でのものになる", () => {
    const base = baseOf(ROWS);
    const table = meshTableOf(base, "stroke");
    expect(table.nearest.fire).toBe(base.nearest.fire);
    expect(table.nearest.medical).toBe(base.nearestByCondition.stroke);
    expect(Array.from(table.totalMin)).toEqual([95, 105, 115, 135]);
  });
});

describe("meshDataOf", () => {
  it("消防と病院の両方の時間があれば、3つの時間のどれも値を持つ", () => {
    expect(DATA.hasTime).toEqual({ total: true, fire: true, medical: true });
  });

  it("どちらかの種類の時間しかなければ、総所要時間は値を持たない", () => {
    const fireOnly = meshDataOf(
      tableOf(ROWS.map((r) => ({ ...r, medical: Number.NaN, medicalIdx: -1 }))),
    );
    expect(fireOnly.hasTime).toEqual({ total: false, fire: true, medical: false });
    const medicalOnly = meshDataOf(
      tableOf(ROWS.map((r) => ({ ...r, fire: Number.NaN, fireIdx: -1 }))),
    );
    expect(medicalOnly.hasTime).toEqual({ total: false, fire: false, medical: true });
  });
});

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
    expect(Array.from(r.facilities.fire.pop.all)).toEqual([150, 20, 5]);
    expect(Array.from(r.facilities.fire.meshes.all)).toEqual([2, 1, 1]);
    expect(Array.from(r.facilities.medical.pop.all)).toEqual([105, 70]);
    expect(Array.from(r.facilities.medical.meshes.all)).toEqual([2, 2]);
    for (const kind of FACILITY_KINDS) {
      expect(Array.from(r.facilities[kind].pop.pass)).toEqual(
        Array.from(r.facilities[kind].pop.all),
      );
      expect(Array.from(r.facilities[kind].meshes.pass)).toEqual(
        Array.from(r.facilities[kind].meshes.all),
      );
    }
  });

  it("しきい値以上のメッシュの人口を数える", () => {
    const r = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    expect(r.popOver).toBe(25);
    expect(r.totalPopOver).toBe(25);
    expect(crossfilter(DATA, NO_CLAUSES, { ...OPTIONS, thresholdMin: 5 }).popOver).toBe(175);
  });

  it("しきい値と比べる時間を総所要時間にすると、総所要時間で数える", () => {
    // 50 分以上は、総所要時間では 65、53、115 分の3つ、消防からの時間ではなし、病院までの時間では 50 分の1つ
    const at50 = { ...OPTIONS, thresholdMin: 50 };
    expect(crossfilter(DATA, NO_CLAUSES, { ...at50, thresholdVar: "total" }).popOver).toBe(75);
    expect(crossfilter(DATA, NO_CLAUSES, { ...at50, thresholdVar: "fire" }).popOver).toBe(0);
    expect(crossfilter(DATA, NO_CLAUSES, { ...at50, thresholdVar: "medical" }).popOver).toBe(5);
    // 条件を満たすメッシュ（消防から 20 分以上の2つ）のうちでは、60 分以上は 115 分の1つ
    const r = crossfilter(DATA, fireAtLeast20, {
      ...OPTIONS,
      thresholdVar: "total",
      thresholdMin: 60,
    });
    expect(r.popOver).toBe(5);
    expect(r.totalPopOver).toBe(55);
  });

  it("ヒストグラムの範囲は、ほかのビューと集計値に効き、自分の棒には効かない", () => {
    const r = crossfilter(DATA, fireAtLeast20, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, true, false, false]);
    expect(r.count).toBe(2);
    expect(r.pop).toBe(25);
    // 自分の棒は、条件を当てない全体と同じ
    expect(Array.from(r.hist.fire.pass)).toEqual(Array.from(r.hist.fire.all));
    // ほかの変数の棒は、条件を満たす2つのメッシュだけ
    expect(sum(r.hist.pop.pass)).toBe(2);
    expect(sum(r.hist.change.pass)).toBe(2);
    expect(sum(r.hist.total.pass)).toBe(2);
    expect(sum(r.hist.medical.pass)).toBe(2);
    expect(sum(r.scatter.pass)).toBe(2);
    expect(Array.from(r.facilities.fire.pop.pass)).toEqual([0, 20, 5]);
    expect(Array.from(r.facilities.medical.pop.pass)).toEqual([5, 20]);
  });

  it("条件は AND でつなぐ", () => {
    const clauses: Clauses = {
      ...fireAtLeast20,
      ranges: { ...fireAtLeast20.ranges, change: [0, toBin(VARS.change, -80)] },
    };
    const r = crossfilter(DATA, clauses, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, true, true, false]);
    expect(r.count).toBe(1);
    // 時間の棒には、変化率の条件だけが効く（-100% の1つ）
    expect(sum(r.hist.fire.pass)).toBe(1);
    // 変化率の棒には、時間の条件だけが効く（20 分以上の2つ）
    expect(sum(r.hist.change.pass)).toBe(2);
  });

  it("総所要時間と病院までの時間の範囲も、条件になる", () => {
    // 総所要時間が 60 分以上は、65 分と 115 分の2つ
    const total: Clauses = {
      ...NO_CLAUSES,
      ranges: { ...NO_CLAUSES.ranges, total: [toBin(VARS.total, 60), VARS.total.bins - 1] },
    };
    expect(Array.from(crossfilter(DATA, total, OPTIONS).fail).map((f) => f !== 0)).toEqual([
      true,
      false,
      true,
      false,
    ]);
    // 病院まで 20 分未満は、10 分と 8 分の2つ
    const medical: Clauses = {
      ...NO_CLAUSES,
      ranges: { ...NO_CLAUSES.ranges, medical: [0, 9] },
    };
    expect(Array.from(crossfilter(DATA, medical, OPTIONS).fail).map((f) => f !== 0)).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });

  it("値のないメッシュは、その変数の棒に数えず、その変数の条件を満たさない", () => {
    const all = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    expect(all.hist.aging.missing).toBe(1);
    expect(sum(all.hist.aging.all)).toBe(3);
    expect(all.hist.fire.missing).toBe(0);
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
    const r = crossfilter(
      DATA,
      { ...NO_CLAUSES, facilities: { fire: [0], medical: null } },
      OPTIONS,
    );
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([false, false, true, true]);
    expect(Array.from(r.facilities.fire.pop.pass)).toEqual([150, 20, 5]);
    expect(sum(r.hist.fire.pass)).toBe(2);
  });

  it("病院を選ぶと、その病院が最寄りのメッシュが残る", () => {
    const r = crossfilter(
      DATA,
      { ...NO_CLAUSES, facilities: { fire: null, medical: [1] } },
      OPTIONS,
    );
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, false, false, true]);
    expect(r.pop).toBe(70);
  });

  it("消防の施設と病院の両方を選ぶと、両方が最寄りのメッシュだけが残る", () => {
    const r = crossfilter(
      DATA,
      { ...NO_CLAUSES, facilities: { fire: [0], medical: [1] } },
      OPTIONS,
    );
    // 消防の施設 0 が最寄りなのは 1、2 番め、病院 1 が最寄りなのは 2、3 番め
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([true, false, true, true]);
    expect(r.count).toBe(1);
    expect(r.pop).toBe(50);
    expect(sum(r.hist.pop.pass)).toBe(1);
  });

  it("施設ごとの棒には、その種類の選択が効かず、もう一方の種類の選択が効く", () => {
    const r = crossfilter(
      DATA,
      { ...NO_CLAUSES, facilities: { fire: [0], medical: [1] } },
      OPTIONS,
    );
    // 消防の棒には、病院の選択だけが効く（2、3 番めのメッシュ）
    expect(Array.from(r.facilities.fire.pop.pass)).toEqual([50, 20, 0]);
    expect(Array.from(r.facilities.fire.meshes.pass)).toEqual([1, 1, 0]);
    // 病院の棒には、消防の選択だけが効く（1、2 番めのメッシュ）
    expect(Array.from(r.facilities.medical.pop.pass)).toEqual([100, 50]);
    expect(Array.from(r.facilities.medical.meshes.pass)).toEqual([1, 1]);
    // all は、条件を当てない全体のまま
    expect(Array.from(r.facilities.fire.pop.all)).toEqual([150, 20, 5]);
    expect(Array.from(r.facilities.medical.pop.all)).toEqual([105, 70]);
  });

  it("散布図の矩形は、ヒストグラムに効き、散布図のビンには効かない", () => {
    const scatter = { x: [0, 9], y: [0, VARS.change.bins - 1] } as const;
    const r = crossfilter(DATA, { ...NO_CLAUSES, scatter }, OPTIONS);
    expect(Array.from(r.fail).map((f) => f !== 0)).toEqual([false, false, true, true]);
    expect(Array.from(r.scatter.pass)).toEqual(Array.from(r.scatter.all));
    expect(sum(r.hist.fire.pass)).toBe(2);
  });

  it("散布図のビンは、y × 横のビンの数 + x に入る", () => {
    const r = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    const first = ROWS[0];
    if (first === undefined) throw new Error("行がない");
    const cell = toBin(VARS.change, first.change) * VARS.fire.bins + toBin(VARS.fire, first.fire);
    expect(r.scatter.all[cell]).toBe(1);
    expect(r.scatter.all.length).toBe(VARS.fire.bins * VARS.change.bins);
  });

  it("散布図の軸を消防からの時間と病院までの時間にすると、その2つのビンに入る", () => {
    const r = crossfilter(DATA, NO_CLAUSES, { ...OPTIONS, scatterX: "fire", scatterY: "medical" });
    const first = ROWS[0];
    if (first === undefined) throw new Error("行がない");
    const cell = toBin(VARS.medical, first.medical) * VARS.fire.bins + toBin(VARS.fire, first.fire);
    expect(r.scatter.all[cell]).toBe(1);
    expect(sum(r.scatter.all)).toBe(4);
  });

  it("人口で数えると、棒の合計が人口になる", () => {
    const r = crossfilter(DATA, NO_CLAUSES, { ...OPTIONS, weight: "pop" });
    expect(sum(r.hist.fire.all)).toBe(175);
    expect(sum(r.hist.total.all)).toBe(175);
    expect(sum(r.hist.aging.all)).toBe(170);
  });

  it("推計搬送人員で数えると、棒の合計が推計搬送人員になり、値のないメッシュは足さない", () => {
    const r = crossfilter(DATA, NO_CLAUSES, { ...OPTIONS, weight: "demand" });
    expect(sum(r.hist.fire.all)).toBe(20);
    expect(sum(r.hist.demand.all)).toBe(20);
    expect(r.hist.demand.missing).toBe(1);
  });

  it("推計搬送人員を、全体、条件を満たす分、そのうちしきい値以上の分に分けて足す", () => {
    const r = crossfilter(DATA, NO_CLAUSES, OPTIONS);
    expect([r.totalDemand, r.demand, r.demandOver]).toEqual([20, 20, 2]);
    // 消防から 20 分以上の2つは、2 人と、値なし
    const far = crossfilter(DATA, fireAtLeast20, OPTIONS);
    expect([far.totalDemand, far.demand, far.demandOver]).toEqual([20, 2, 2]);
  });

  it("時間の値がない表では、時間の棒が空になり、しきい値以上の人口は 0 になる", () => {
    const noTime = meshDataOf(
      tableOf(
        ROWS.map((r) => ({
          ...r,
          fire: Number.NaN,
          fireIdx: -1,
          medical: Number.NaN,
          medicalIdx: -1,
        })),
      ),
    );
    expect(noTime.hasTime).toEqual({ total: false, fire: false, medical: false });
    const r = crossfilter(noTime, NO_CLAUSES, OPTIONS);
    expect(sum(r.hist.fire.all)).toBe(0);
    expect(r.hist.fire.missing).toBe(4);
    expect(r.hist.total.missing).toBe(4);
    expect(r.popOver).toBe(0);
    expect(r.pop).toBe(175);
    expect(sum(r.facilities.fire.pop.all)).toBe(0);
    expect(sum(r.facilities.medical.pop.all)).toBe(0);
  });

  it("病院までの時間だけがない表では、総所要時間の棒も空になり、消防からの時間の棒は残る", () => {
    const fireOnly = meshDataOf(
      tableOf(ROWS.map((r) => ({ ...r, medical: Number.NaN, medicalIdx: -1 }))),
    );
    const r = crossfilter(fireOnly, NO_CLAUSES, { ...OPTIONS, thresholdVar: "total" });
    expect(r.hist.total.missing).toBe(4);
    expect(r.hist.medical.missing).toBe(4);
    expect(sum(r.hist.fire.all)).toBe(4);
    expect(r.popOver).toBe(0);
    expect(Array.from(r.facilities.fire.pop.all)).toEqual([150, 20, 5]);
    expect(sum(r.facilities.medical.pop.all)).toBe(0);
  });
});

// 1行ずつ素直に判定した結果と比べる
const timeArb = fc.oneof(
  { weight: 4, arbitrary: fc.integer({ min: 0, max: 90 }) },
  { weight: 1, arbitrary: fc.constant(Number.NaN) },
);

const rowArb: fc.Arbitrary<Row> = fc.record({
  lon: fc.double({ min: 137, max: 139, noNaN: true }),
  lat: fc.double({ min: 35, max: 37, noNaN: true }),
  pop: fc.integer({ min: 0, max: 5000 }),
  change: fc.oneof(fc.integer({ min: -100, max: 60 }), fc.constant(Number.NaN)),
  aging: fc.oneof(fc.integer({ min: 0, max: 100 }), fc.constant(Number.NaN)),
  demand: fc.oneof(fc.integer({ min: 0, max: 500 }), fc.constant(Number.NaN)),
  fire: timeArb,
  fireIdx: fc.integer({ min: -1, max: 2 }),
  medical: timeArb,
  medicalIdx: fc.integer({ min: -1, max: 1 }),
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
    total: rangeArb("total"),
    fire: rangeArb("fire"),
    medical: rangeArb("medical"),
    pop: rangeArb("pop"),
    change: rangeArb("change"),
    aging: rangeArb("aging"),
    demand: rangeArb("demand"),
  }),
  scatter: fc.constant(null),
  geo: fc.option(fc.constant({ west: 137.5, east: 138.5, south: 35.5, north: 36.5 }), {
    nil: null,
  }),
  facilities: fc.record({
    fire: fc.option(fc.subarray([0, 1, 2], { minLength: 1 }), { nil: null }),
    medical: fc.option(fc.subarray([0, 1], { minLength: 1 }), { nil: null }),
  }),
});

/** 除く条件。変数の範囲か、施設の種類の選択 */
type Skip =
  | { readonly view: "range"; readonly key: VarKey }
  | { readonly view: "facilities"; readonly kind: FacilityKind }
  | null;

const passesAll = (data: MeshData, clauses: Clauses, i: number, skip: Skip): boolean => {
  const { table, bins } = data;
  for (const key of VAR_KEYS) {
    const range = clauses.ranges[key];
    if ((skip?.view === "range" && skip.key === key) || range === null) continue;
    const bin = bins[key][i] ?? -1;
    if (bin < range[0] || bin > range[1]) return false;
  }
  const { geo, facilities } = clauses;
  if (geo !== null) {
    const lon = table.lon[i] ?? 0;
    const lat = table.lat[i] ?? 0;
    if (lon < geo.west || lon > geo.east || lat < geo.south || lat > geo.north) return false;
  }
  for (const kind of FACILITY_KINDS) {
    const chosen = facilities[kind];
    if ((skip?.view === "facilities" && skip.kind === kind) || chosen === null) continue;
    if (!chosen.includes(table.nearest[kind].idx[i] ?? -1)) return false;
  }
  return true;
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
        const demands = rows.map((row) => (Number.isNaN(row.demand) ? 0 : row.demand));
        expect(r.demand).toBe(sum(demands.map((d, i) => (expected[i] === true ? d : 0))));
        expect(r.totalDemand).toBe(sum(demands));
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
            if (bin >= 0 && passesAll(data, clauses, i, { view: "range", key })) {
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

  it("施設ごとの pass は、その種類の選択を除いて判定した結果と同じになる", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 40 }), clausesArb, (rows, clauses) => {
        const data = meshDataOf(tableOf(rows));
        const r = crossfilter(data, clauses, OPTIONS);
        for (const kind of FACILITY_KINDS) {
          const count = OPTIONS.facilityCounts[kind];
          const pop = new Array<number>(count).fill(0);
          const meshes = new Array<number>(count).fill(0);
          rows.forEach((row, i) => {
            const idx = kind === "fire" ? row.fireIdx : row.medicalIdx;
            if (idx >= 0 && passesAll(data, clauses, i, { view: "facilities", kind })) {
              pop[idx] = (pop[idx] ?? 0) + row.pop;
              meshes[idx] = (meshes[idx] ?? 0) + 1;
            }
          });
          expect(Array.from(r.facilities[kind].pop.pass)).toEqual(pop);
          expect(Array.from(r.facilities[kind].meshes.pass)).toEqual(meshes);
        }
      }),
    );
  });
});
