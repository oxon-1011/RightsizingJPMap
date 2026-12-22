import { describe, expect, it } from "vitest";
import { meshDataOf, NO_CLAUSES } from "./crossfilter";
import { FACILITY_KINDS, kindsOf, type MeshSize, type Study20Manifest, TIME_MODES } from "./data";
import {
  type FacilitiesByKind,
  type Facility,
  type MeshBase,
  type MeshTable,
  meshTableOf,
} from "./mesh-table";
import {
  clauseItems,
  colorVarsOf,
  DEFAULT_SETTINGS,
  EXAMPLES,
  type Example,
  exampleAvailable,
  exampleTimes,
  fitToData,
  INITIAL_STATE,
  rankKindOf,
  type StudyState,
  THRESHOLDS,
  toggleFacility,
  withExample,
  withGeo,
  withoutClause,
  withRange,
  withScatter,
  withSettings,
} from "./state";
import { everyCondition } from "./test-support";
import { VARS } from "./vars";

/** 消防からの時間と病院までの時間だけを決めた、メッシュの表。2つの配列の長さは同じにする */
const tableOf = (fireMin: readonly number[], medicalMin: readonly number[]): MeshTable => {
  const n = fireMin.length;
  const medical = {
    timeMin: Float32Array.from(medicalMin),
    distanceKm: new Float32Array(n),
    idx: new Int16Array(n),
  };
  const base: MeshBase = {
    length: n,
    code: new Uint32Array(n),
    lon: new Float64Array(n),
    lat: new Float64Array(n),
    pop: new Float32Array(n),
    changePct: new Float32Array(n),
    agingPct: new Float32Array(n),
    demand: new Float32Array(n),
    nearest: {
      fire: {
        timeMin: Float32Array.from(fireMin),
        distanceKm: new Float32Array(n),
        idx: new Int16Array(n),
      },
      medical,
    },
    nearestByCondition: everyCondition(medical),
  };
  return meshTableOf(base, "any");
};

const NaN_ = Number.NaN;

const facility = (idx: number, name: string): Facility => ({
  kind: "fire",
  idx,
  ids: [`fire-${idx}`],
  type: "fire_station",
  hqName: "消防本部",
  name,
  withHq: false,
  lon: 138,
  lat: 36,
  ambulances: 1,
  ambulancesAsOf: "2025-04-01",
});

const hospital = (idx: number, name: string): Facility => ({
  kind: "medical",
  idx,
  ids: [`medical-${idx}`],
  name,
  address: "長野県千曲市1-1",
  lon: 138,
  lat: 36,
  beds: 100,
  asOf: "2026-06-01",
  conditions: ["severe"],
});

// 総所要時間を見ている状態。総所要時間の範囲は 40 分以上
const full: StudyState = {
  settings: INITIAL_STATE.settings,
  clauses: {
    ranges: {
      total: [10, 35],
      fire: null,
      medical: null,
      pop: null,
      change: [0, 9],
      aging: null,
      demand: null,
    },
    scatter: { x: [0, 4], y: [0, 9] },
    geo: { west: 138, east: 138.5, south: 36, north: 36.5 },
    facilities: { fire: [1, 0, 2], medical: [0] },
  },
};

// 3つの時間のどれにも範囲がある状態。見る時間を変えたときに、どれが残るかを確かめるために使う
const allTimes: StudyState = {
  settings: full.settings,
  clauses: {
    ...full.clauses,
    ranges: { ...full.clauses.ranges, total: [10, 35], fire: [10, 30], medical: [5, 14] },
  },
};

describe("DEFAULT_SETTINGS", () => {
  it("はじめは総所要時間を見て、総所要時間で塗り、消防からの時間と病院までの時間を散布図の軸にする", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      timeMode: "total",
      colorBy: "total",
      scatterX: "fire",
      scatterY: "medical",
      thresholdMin: 40,
      rankKind: "fire",
    });
  });

  it("しきい値のはじめの値は、どの時間でも、その時間の選択肢にある", () => {
    for (const { options, initial } of Object.values(THRESHOLDS)) {
      expect(options).toContain(initial);
    }
    expect(DEFAULT_SETTINGS.thresholdMin).toBe(THRESHOLDS.total.initial);
  });
});

describe("toggleFacility", () => {
  it("選んでいなければ足し、選んでいれば外す。なくなれば条件をなくす", () => {
    const one = toggleFacility(NO_CLAUSES, { kind: "fire", idx: 3 });
    expect(one.facilities).toEqual({ fire: [3], medical: null });
    expect(toggleFacility(one, { kind: "fire", idx: 5 }).facilities.fire).toEqual([3, 5]);
    expect(toggleFacility(one, { kind: "fire", idx: 3 }).facilities.fire).toBeNull();
  });

  it("種類ごとに選ぶ。もう一方の種類の選択は変えない", () => {
    const fire = toggleFacility(NO_CLAUSES, { kind: "fire", idx: 3 });
    const both = toggleFacility(fire, { kind: "medical", idx: 3 });
    expect(both.facilities).toEqual({ fire: [3], medical: [3] });
    expect(toggleFacility(both, { kind: "medical", idx: 3 }).facilities).toEqual({
      fire: [3],
      medical: null,
    });
  });
});

describe("withSettings", () => {
  it("年やしきい値を変えても、条件は残る", () => {
    const next = withSettings(full, { year: 2070, thresholdMin: 30, colorBy: "pop" });
    expect(next.settings.year).toBe(2070);
    expect(next.settings.thresholdMin).toBe(30);
    expect(next.clauses).toEqual(full.clauses);
  });

  it("散布図の軸を変えると、散布図の矩形だけを外す", () => {
    const next = withSettings(full, { scatterY: "aging" });
    expect(next.clauses.scatter).toBeNull();
    expect(next.clauses.ranges).toEqual(full.clauses.ranges);
    expect(next.clauses.facilities).toEqual({ fire: [1, 0, 2], medical: [0] });
  });

  it("見る時間が同じなら、時間の範囲と施設の選択を外さない", () => {
    const next = withSettings(allTimes, { timeMode: "total", year: 2070 });
    expect(next.clauses).toEqual(allTimes.clauses);
    expect(next.settings.thresholdMin).toBe(allTimes.settings.thresholdMin);
  });

  it("見る時間を変えると、ほかの時間の範囲を外す", () => {
    expect(withSettings(allTimes, { timeMode: "fire" }).clauses.ranges).toEqual({
      ...allTimes.clauses.ranges,
      total: null,
      medical: null,
    });
    expect(withSettings(allTimes, { timeMode: "medical" }).clauses.ranges).toEqual({
      ...allTimes.clauses.ranges,
      total: null,
      fire: null,
    });
    const inFire: StudyState = {
      settings: { ...allTimes.settings, timeMode: "fire" },
      clauses: allTimes.clauses,
    };
    expect(withSettings(inFire, { timeMode: "total" }).clauses.ranges).toEqual({
      ...allTimes.clauses.ranges,
      fire: null,
      medical: null,
    });
  });

  it("見る時間を変えても、時間でない変数の範囲、散布図の矩形、地図の範囲は残る", () => {
    const next = withSettings(full, { timeMode: "fire" });
    expect(next.clauses.ranges.change).toEqual([0, 9]);
    expect(next.clauses.scatter).toEqual(full.clauses.scatter);
    expect(next.clauses.geo).toEqual(full.clauses.geo);
  });

  it("見る時間を変えると、地図に印の出ない種類の施設の選択を外す", () => {
    expect(withSettings(full, { timeMode: "fire" }).clauses.facilities.medical).toBeNull();
    expect(withSettings(full, { timeMode: "medical" }).clauses.facilities.fire).toBeNull();
  });

  it("見る時間を変えても、印の出る種類の施設の選択は残す", () => {
    expect(withSettings(full, { timeMode: "fire" }).clauses.facilities).toEqual({
      fire: [1, 0, 2],
      medical: null,
    });
    expect(withSettings(full, { timeMode: "medical" }).clauses.facilities).toEqual({
      fire: null,
      medical: [0],
    });
    // 総所要時間では、消防と病院の両方の印が出る
    const inFire: StudyState = {
      settings: { ...full.settings, timeMode: "fire" },
      clauses: { ...full.clauses, facilities: { fire: [1, 0, 2], medical: null } },
    };
    expect(withSettings(inFire, { timeMode: "total" }).clauses.facilities).toEqual({
      fire: [1, 0, 2],
      medical: null,
    });
  });

  it("地図を時間で塗っていれば、見る時間を変えたときに、新しい時間で塗る", () => {
    expect(full.settings.colorBy).toBe("total");
    expect(withSettings(full, { timeMode: "fire" }).settings.colorBy).toBe("fire");
    expect(withSettings(full, { timeMode: "medical" }).settings.colorBy).toBe("medical");
  });

  it("地図を時間でない変数で塗っていれば、見る時間を変えても、塗りは変えない", () => {
    const aging: StudyState = { ...full, settings: { ...full.settings, colorBy: "aging" } };
    expect(withSettings(aging, { timeMode: "fire" }).settings.colorBy).toBe("aging");
    expect(withSettings(full, { timeMode: "fire", colorBy: "pop" }).settings.colorBy).toBe("pop");
  });

  it("しきい値が新しい時間の選択肢になければ、はじめの値にする", () => {
    // 40 分は、消防からの時間の選択肢にない
    expect(full.settings.thresholdMin).toBe(40);
    expect(withSettings(full, { timeMode: "fire" }).settings.thresholdMin).toBe(
      THRESHOLDS.fire.initial,
    );
    // 45 分は、総所要時間の選択肢にない
    const fire45: StudyState = {
      ...full,
      settings: { ...full.settings, timeMode: "fire", thresholdMin: 45 },
    };
    expect(withSettings(fire45, { timeMode: "total" }).settings.thresholdMin).toBe(
      THRESHOLDS.total.initial,
    );
  });

  it("しきい値が新しい時間の選択肢にあれば、そのままにする", () => {
    // 30 分は、総所要時間と消防からの時間の両方の選択肢にある
    const total30: StudyState = { ...full, settings: { ...full.settings, thresholdMin: 30 } };
    expect(withSettings(total30, { timeMode: "fire" }).settings.thresholdMin).toBe(30);
    const fire15: StudyState = {
      ...full,
      settings: { ...full.settings, timeMode: "fire", thresholdMin: 15 },
    };
    expect(withSettings(fire15, { timeMode: "medical" }).settings.thresholdMin).toBe(15);
  });
});

describe("withSettings（傷病）", () => {
  it("傷病を変えると、病院までの時間と総所要時間の範囲、病院の選択、病院までの時間を軸にした散布図の矩形を外す", () => {
    expect(allTimes.settings.scatterY).toBe("medical");
    const next = withSettings(allTimes, { condition: "stroke" });
    expect(next.settings.condition).toBe("stroke");
    expect(next.clauses.ranges).toEqual({
      ...allTimes.clauses.ranges,
      total: null,
      medical: null,
    });
    expect(next.clauses.scatter).toBeNull();
    expect(next.clauses.facilities).toEqual({ fire: [1, 0, 2], medical: null });
    expect(next.clauses.geo).toEqual(allTimes.clauses.geo);
  });

  it("散布図の軸がどちらも病院までの時間に頼らなければ、矩形は残る", () => {
    const state: StudyState = {
      ...full,
      settings: { ...full.settings, scatterX: "fire", scatterY: "demand" },
    };
    expect(withSettings(state, { condition: "child" }).clauses.scatter).toEqual(
      full.clauses.scatter,
    );
  });

  it("傷病が同じなら、条件は残る", () => {
    expect(withSettings(full, { condition: "any" }).clauses).toEqual(full.clauses);
  });

  it("数えるものと、二次医療圏の境界の表示を変えても、条件は残る", () => {
    const next = withSettings(full, { weight: "demand", showMedicalAreas: false });
    expect(next.clauses).toEqual(full.clauses);
    expect(next.settings).toMatchObject({ weight: "demand", showMedicalAreas: false });
  });
});

describe("rankKindOf", () => {
  it("総所要時間を見ている間は、選んだ種類の施設を棒に出す", () => {
    expect(rankKindOf({ ...DEFAULT_SETTINGS, timeMode: "total", rankKind: "fire" })).toBe("fire");
    expect(rankKindOf({ ...DEFAULT_SETTINGS, timeMode: "total", rankKind: "medical" })).toBe(
      "medical",
    );
  });

  it("消防からの時間か病院までの時間を見ている間は、選んだ種類によらず、その時間の施設を棒に出す", () => {
    expect(rankKindOf({ ...DEFAULT_SETTINGS, timeMode: "fire", rankKind: "medical" })).toBe("fire");
    expect(rankKindOf({ ...DEFAULT_SETTINGS, timeMode: "medical", rankKind: "fire" })).toBe(
      "medical",
    );
  });
});

describe("colorVarsOf", () => {
  it("地図を塗る変数の選択肢は、見ている時間と、時間でない変数にする", () => {
    expect(colorVarsOf({ ...DEFAULT_SETTINGS, timeMode: "total" })).toEqual([
      "total",
      "pop",
      "change",
      "aging",
      "demand",
    ]);
    expect(colorVarsOf({ ...DEFAULT_SETTINGS, timeMode: "fire" })).toEqual([
      "fire",
      "pop",
      "change",
      "aging",
      "demand",
    ]);
    expect(colorVarsOf({ ...DEFAULT_SETTINGS, timeMode: "medical" })).toEqual([
      "medical",
      "pop",
      "change",
      "aging",
      "demand",
    ]);
  });
});

describe("fitToData", () => {
  it("時間の値があれば、同じ state を返す", () => {
    expect(fitToData(full, meshDataOf(tableOf([5, 15], [10, 30])))).toBe(full);
    expect(fitToData(allTimes, meshDataOf(tableOf([5, 15], [10, 30])))).toBe(allTimes);
  });

  it("時間の値がなければ、時間の範囲、時間を軸にした散布図の矩形、施設の選択を外し、塗りを人口にする", () => {
    const next = fitToData(allTimes, meshDataOf(tableOf([NaN_, NaN_], [NaN_, NaN_])));
    expect(next.clauses.ranges).toEqual({
      total: null,
      fire: null,
      medical: null,
      pop: null,
      change: [0, 9],
      aging: null,
      demand: null,
    });
    expect(next.clauses.scatter).toBeNull();
    expect(next.clauses.facilities).toEqual({ fire: null, medical: null });
    expect(next.clauses.geo).toEqual(full.clauses.geo);
    expect(next.settings.colorBy).toBe("pop");
  });

  it("病院までの時間だけがなければ、総所要時間と病院の条件を外し、消防の条件は残す", () => {
    const next = fitToData(allTimes, meshDataOf(tableOf([5, 15], [NaN_, NaN_])));
    expect(next.clauses.ranges).toEqual({
      total: null,
      fire: [10, 30],
      medical: null,
      pop: null,
      change: [0, 9],
      aging: null,
      demand: null,
    });
    expect(next.clauses.facilities).toEqual({ fire: [1, 0, 2], medical: null });
    // 散布図の縦の軸が病院までの時間なので、矩形も外す
    expect(next.clauses.scatter).toBeNull();
    expect(next.clauses.geo).toEqual(full.clauses.geo);
    // 総所要時間で塗れないので、人口で塗る
    expect(allTimes.settings.colorBy).toBe("total");
    expect(next.settings.colorBy).toBe("pop");
  });

  it("病院までの時間だけがなくても、消防からの時間の塗りと、消防からの時間を軸にした散布図の矩形は残す", () => {
    const state: StudyState = {
      settings: {
        ...full.settings,
        timeMode: "fire",
        colorBy: "fire",
        scatterX: "fire",
        scatterY: "aging",
      },
      clauses: {
        ...NO_CLAUSES,
        ranges: { ...NO_CLAUSES.ranges, fire: [10, 30] },
        scatter: { x: [0, 4], y: [0, 9] },
        facilities: { fire: [1], medical: null },
      },
    };
    expect(fitToData(state, meshDataOf(tableOf([5, 15], [NaN_, NaN_])))).toBe(state);
  });

  it("時間を軸にしていない散布図の矩形と、時間でない塗りは残す", () => {
    const state: StudyState = {
      settings: { ...full.settings, scatterX: "pop", scatterY: "aging", colorBy: "aging" },
      clauses: full.clauses,
    };
    const next = fitToData(state, meshDataOf(tableOf([NaN_], [NaN_])));
    expect(next.clauses.scatter).toEqual(full.clauses.scatter);
    expect(next.settings).toBe(state.settings);
  });

  it("外すものがなければ、同じ state を返す", () => {
    const state: StudyState = {
      settings: { ...full.settings, colorBy: "pop" },
      clauses: { ...NO_CLAUSES, ranges: { ...NO_CLAUSES.ranges, pop: [1, 2] } },
    };
    expect(fitToData(state, meshDataOf(tableOf([NaN_], [NaN_])))).toBe(state);
  });
});

describe("exampleTimes", () => {
  it("例の条件が使う時間を返す", () => {
    expect(EXAMPLES.map(exampleTimes)).toEqual([["total"], ["fire"], ["medical"], []]);
  });

  it("施設の選択は、その種類の施設との間の時間を使うものとして数える", () => {
    const byFacility: Example = {
      id: "by-facility",
      label: "施設を選ぶ例",
      settings: {},
      clauses: { ...NO_CLAUSES, facilities: { fire: null, medical: [0] } },
    };
    expect(exampleTimes(byFacility)).toEqual(["medical"]);
    const both: Example = {
      ...byFacility,
      clauses: {
        ...NO_CLAUSES,
        ranges: { ...NO_CLAUSES.ranges, total: [10, 35] },
        facilities: { fire: [0], medical: [0] },
      },
    };
    expect(exampleTimes(both)).toEqual(["total", "fire", "medical"]);
  });
});

describe("exampleAvailable", () => {
  // 消防のリンクテーブルは 1km と 500m にあり、病院のリンクテーブルは 1km にだけある
  const manifest: Study20Manifest = {
    exportedAt: "2026-12-14T08:45:21Z",
    meshes: [
      { meshSize: "1km", meshFile: "mesh_1km.parquet", popFile: "mesh_pop_1km.parquet" },
      { meshSize: "500m", meshFile: "mesh_500m.parquet", popFile: "mesh_pop_500m.parquet" },
    ],
    facilities: [
      { facilityKind: "fire", siteFile: "sites_fire.parquet" },
      { facilityKind: "medical", siteFile: "facilities_medical.parquet" },
    ],
    links: [
      {
        meshSize: "1km",
        facilityKind: "fire",
        nearestFile: "nearest_fire_1km.parquet",
        roadNetwork: "OpenStreetMap",
      },
      {
        meshSize: "500m",
        facilityKind: "fire",
        nearestFile: "nearest_fire_500m.parquet",
        roadNetwork: "OpenStreetMap",
      },
      {
        meshSize: "1km",
        facilityKind: "medical",
        nearestFile: "nearest_medical_1km.parquet",
        roadNetwork: "OpenStreetMap",
      },
    ],
    conditions: [],
    medicalAreaFile: "secondary_medical_area.csv",
  };

  const availableIds = (meshSize: MeshSize): readonly string[] =>
    EXAMPLES.filter((example) => exampleAvailable(example, manifest, meshSize)).map((e) => e.id);

  it("消防と病院の両方のリンクテーブルがあるメッシュの大きさでは、どの例も選べる", () => {
    expect(availableIds("1km")).toEqual(EXAMPLES.map((e) => e.id));
  });

  it("病院のリンクテーブルがないメッシュの大きさでは、総所要時間と病院までの時間を使う例を選べない", () => {
    expect(availableIds("500m")).toEqual(["far-and-shrinking", "dense"]);
  });
});

describe("clauseItems と withoutClause", () => {
  const facilities: FacilitiesByKind = {
    fire: [facility(0, "坂城消防署"), facility(1, "戸倉上山田消防署"), facility(2, "更埴消防署")],
    medical: [hospital(0, "千曲中央病院")],
  };

  it("条件がなければ、空になる", () => {
    expect(clauseItems(INITIAL_STATE, facilities)).toEqual([]);
  });

  it("いまの条件を、文にする", () => {
    const items = clauseItems(full, facilities);
    expect(items.map((i) => i.id)).toEqual([
      "total",
      "change",
      "scatter",
      "geo",
      "facilities:fire",
      "facilities:medical",
    ]);
    expect(items[0]).toEqual({ id: "total", label: "総所要時間", text: "40 分以上" });
    expect(items[1]?.text).toBe("-100〜-50 %");
    expect(items[2]).toEqual({
      id: "scatter",
      label: "組み合わせの範囲",
      text: "最寄りの消防の施設からの時間 0〜10 分、最寄りの病院までの時間 0〜20 分",
    });
    expect(items[4]).toEqual({
      id: "facilities:fire",
      label: "最寄りの消防の施設",
      text: "戸倉上山田消防署、坂城消防署 ほか 1",
    });
    expect(items[5]).toEqual({
      id: "facilities:medical",
      label: "最寄りの病院",
      text: "千曲中央病院",
    });
  });

  it("消防からの時間と病院までの時間の範囲は、時間の向きが分かる見出しにする", () => {
    const items = clauseItems(allTimes, facilities);
    expect(items.slice(0, 3)).toEqual([
      { id: "total", label: "総所要時間", text: "40 分以上" },
      { id: "fire", label: "最寄りの消防の施設からの時間", text: "20 分以上" },
      { id: "medical", label: "最寄りの病院までの時間", text: "10〜30 分" },
    ]);
  });

  it("施設の表にない番号は、番号で書く", () => {
    const state: StudyState = {
      ...INITIAL_STATE,
      clauses: { ...NO_CLAUSES, facilities: { fire: null, medical: [0, 7] } },
    };
    expect(clauseItems(state, facilities)).toEqual([
      { id: "facilities:medical", label: "最寄りの病院", text: "千曲中央病院、施設 7" },
    ]);
  });

  it("1つずつ外せる", () => {
    const items = clauseItems(allTimes, facilities);
    expect(items).toHaveLength(8);
    const cleared = items.reduce(
      (clauses, item) => withoutClause(clauses, item.id),
      allTimes.clauses,
    );
    expect(cleared).toEqual(NO_CLAUSES);
  });

  it("施設の選択は、種類ごとに外せる", () => {
    expect(withoutClause(full.clauses, "facilities:fire").facilities).toEqual({
      fire: null,
      medical: [0],
    });
    expect(withoutClause(full.clauses, "facilities:medical").facilities).toEqual({
      fire: [1, 0, 2],
      medical: null,
    });
  });

  it("範囲、矩形、地図の範囲を置き換える", () => {
    expect(withRange(NO_CLAUSES, "pop", [1, 2]).ranges.pop).toEqual([1, 2]);
    expect(withScatter(full.clauses, null).scatter).toBeNull();
    expect(withGeo(full.clauses, null).geo).toBeNull();
  });
});

describe("EXAMPLES", () => {
  const exampleOf = (id: string): Example => {
    const example = EXAMPLES.find((e) => e.id === id);
    if (example === undefined) throw new Error(`例がない: ${id}`);
    return example;
  };

  it("例を当てると、条件が例のものに置き換わり、設定の一部が変わる", () => {
    const example = exampleOf("far-and-shrinking");
    const next = withExample(full, example);
    expect(next.clauses).toEqual(example.clauses);
    expect(next.settings.timeMode).toBe("fire");
    expect(next.settings.colorBy).toBe("change");
    expect(next.settings.meshSize).toBe(full.settings.meshSize);
  });

  it("例を当てると、しきい値を、例の見る時間に合わせる", () => {
    // 総所要時間の 40 分は、消防からの時間と病院までの時間の選択肢にない
    expect(withExample(full, exampleOf("far-and-shrinking")).settings.thresholdMin).toBe(
      THRESHOLDS.fire.initial,
    );
    expect(withExample(full, exampleOf("far-from-hospital")).settings).toMatchObject({
      timeMode: "medical",
      colorBy: "medical",
      thresholdMin: THRESHOLDS.medical.initial,
    });
    // 見る時間が変わらない例では、しきい値を変えない
    const total60: StudyState = { ...full, settings: { ...full.settings, thresholdMin: 60 } };
    expect(withExample(total60, exampleOf("long-total-and-aged")).settings.thresholdMin).toBe(60);
  });

  it("例の id は重ならず、範囲はビンの数に収まる", () => {
    expect(EXAMPLES.map((e) => e.id)).toEqual([
      "long-total-and-aged",
      "far-and-shrinking",
      "far-from-hospital",
      "dense",
    ]);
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

  it("例の条件は、例を当てたあとの見る時間で画面に出るものだけである", () => {
    for (const example of EXAMPLES) {
      const { timeMode } = withExample(INITIAL_STATE, example).settings;
      for (const mode of TIME_MODES) {
        if (mode !== timeMode) expect(example.clauses.ranges[mode]).toBeNull();
      }
      for (const kind of FACILITY_KINDS) {
        if (!kindsOf(timeMode).includes(kind)) {
          expect(example.clauses.facilities[kind]).toBeNull();
        }
      }
    }
  });
});
