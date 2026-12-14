import { describe, expect, it } from "vitest";
import { meshDataOf, NO_CLAUSES } from "./crossfilter";
import type { Facility, MeshTable } from "./mesh-table";
import {
  clauseItems,
  EXAMPLES,
  exampleUsesTime,
  fitToData,
  INITIAL_STATE,
  type StudyState,
  toggleFacility,
  withExample,
  withGeo,
  withoutClause,
  withRange,
  withScatter,
  withSettings,
} from "./state";
import { VARS } from "./vars";

const tableOf = (timeMin: readonly number[]): MeshTable => ({
  length: timeMin.length,
  code: new Uint32Array(timeMin.length),
  lon: new Float64Array(timeMin.length),
  lat: new Float64Array(timeMin.length),
  pop: new Float32Array(timeMin.length),
  changePct: new Float32Array(timeMin.length),
  agingPct: new Float32Array(timeMin.length),
  timeMin: Float32Array.from(timeMin),
  facilityIdx: new Int16Array(timeMin.length),
});

const facility = (idx: number, name: string): Facility => ({
  kind: "fire",
  idx,
  type: "fire_station",
  hqName: "消防本部",
  name,
  withHq: false,
  lon: 138,
  lat: 36,
  ambulances: 1,
  ambulancesAsOf: "2025-04-01",
});

const full: StudyState = {
  settings: INITIAL_STATE.settings,
  clauses: {
    ranges: { time: [10, 30], pop: null, change: [0, 9], aging: null },
    scatter: { x: [0, 4], y: [0, 9] },
    geo: { west: 138, east: 138.5, south: 36, north: 36.5 },
    facilities: [1, 0, 2],
  },
};

describe("toggleFacility", () => {
  it("選んでいなければ足し、選んでいれば外す。なくなれば条件をなくす", () => {
    const one = toggleFacility(NO_CLAUSES, 3);
    expect(one.facilities).toEqual([3]);
    expect(toggleFacility(one, 5).facilities).toEqual([3, 5]);
    expect(toggleFacility(one, 3).facilities).toBeNull();
  });
});

describe("withSettings", () => {
  it("年やしきい値を変えても、条件は残る", () => {
    const next = withSettings(full, { year: 2070, thresholdMin: 30, colorBy: "pop" });
    expect(next.settings.year).toBe(2070);
    expect(next.clauses).toEqual(full.clauses);
  });

  it("散布図の軸を変えると、散布図の矩形だけを外す", () => {
    const next = withSettings(full, { scatterY: "aging" });
    expect(next.clauses.scatter).toBeNull();
    expect(next.clauses.ranges).toEqual(full.clauses.ranges);
    expect(next.clauses.facilities).toEqual([1, 0, 2]);
  });
});

describe("fitToData", () => {
  it("時間の値があれば、同じ state を返す", () => {
    expect(fitToData(full, meshDataOf(tableOf([5, 15])))).toBe(full);
  });

  it("時間の値がなければ、時間の範囲、時間を軸にした散布図の矩形、施設の選択を外し、塗りを人口にする", () => {
    const next = fitToData(full, meshDataOf(tableOf([Number.NaN, Number.NaN])));
    expect(next.clauses.ranges).toEqual({ time: null, pop: null, change: [0, 9], aging: null });
    expect(next.clauses.scatter).toBeNull();
    expect(next.clauses.facilities).toBeNull();
    expect(next.clauses.geo).toEqual(full.clauses.geo);
    expect(next.settings.colorBy).toBe("pop");
  });

  it("時間を軸にしていない散布図の矩形と、時間でない塗りは残す", () => {
    const state: StudyState = {
      settings: { ...full.settings, scatterX: "pop", scatterY: "aging", colorBy: "aging" },
      clauses: full.clauses,
    };
    const next = fitToData(state, meshDataOf(tableOf([Number.NaN])));
    expect(next.clauses.scatter).toEqual(full.clauses.scatter);
    expect(next.settings).toBe(state.settings);
  });

  it("外すものがなければ、同じ state を返す", () => {
    const state: StudyState = {
      settings: { ...full.settings, colorBy: "pop" },
      clauses: { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, pop: [1, 2] } },
    };
    expect(fitToData(state, meshDataOf(tableOf([Number.NaN])))).toBe(state);
  });
});

describe("exampleUsesTime", () => {
  it("時間の範囲を持つ例を見分ける", () => {
    expect(EXAMPLES.map(exampleUsesTime)).toEqual([true, true, true, false]);
  });
});

describe("clauseItems と withoutClause", () => {
  const facilities = [
    facility(0, "坂城消防署"),
    facility(1, "戸倉上山田消防署"),
    facility(2, "更埴消防署"),
  ];

  it("条件がなければ、空になる", () => {
    expect(clauseItems(INITIAL_STATE, facilities)).toEqual([]);
  });

  it("いまの条件を、文にする", () => {
    const items = clauseItems(full, facilities);
    expect(items.map((i) => i.id)).toEqual(["time", "change", "scatter", "geo", "facilities"]);
    expect(items[0]).toEqual({
      id: "time",
      label: "最寄りの消防の施設からの時間",
      text: "20 分以上",
    });
    expect(items[1]?.text).toBe("-100〜-50 %");
    expect(items[4]).toMatchObject({
      label: "最寄りの消防の施設",
      text: "戸倉上山田消防署、坂城消防署 ほか 1",
    });
  });

  it("施設の種類が病院なら、時間と施設の見出しを病院のものにする", () => {
    const medical = { ...full, settings: { ...full.settings, facilityKind: "medical" as const } };
    const items = clauseItems(medical, facilities);
    expect(items[0]?.label).toBe("最寄りの病院までの時間");
    expect(items[2]?.text).toContain("最寄りの病院までの時間 ");
    expect(items[4]?.label).toBe("最寄りの病院");
  });

  it("1つずつ外せる", () => {
    const items = clauseItems(full, facilities);
    const cleared = items.reduce((clauses, item) => withoutClause(clauses, item.id), full.clauses);
    expect(cleared).toEqual(NO_CLAUSES);
  });

  it("範囲、矩形、地図の範囲を置き換える", () => {
    expect(withRange(NO_CLAUSES, "pop", [1, 2]).ranges.pop).toEqual([1, 2]);
    expect(withScatter(full.clauses, null).scatter).toBeNull();
    expect(withGeo(full.clauses, null).geo).toBeNull();
  });
});

describe("EXAMPLES", () => {
  it("例を当てると、条件が例のものに置き換わり、設定の一部が変わる", () => {
    const [first] = EXAMPLES;
    if (first === undefined) throw new Error("例がない");
    const next = withExample(full, first);
    expect(next.clauses).toEqual(first.clauses);
    expect(next.settings.colorBy).toBe("change");
    expect(next.settings.meshSize).toBe(full.settings.meshSize);
  });

  it("例の id は重ならず、範囲はビンの数に収まる", () => {
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
    for (const example of EXAMPLES) {
      for (const [key, range] of Object.entries(example.clauses.ranges)) {
        if (range === null) continue;
        const def = Object.values(VARS).find((v) => v.key === key);
        expect(range[0]).toBeGreaterThanOrEqual(0);
        expect(range[1]).toBeLessThan(def?.bins ?? 0);
      }
    }
  });
});
